import {
  Browsers,
  DisconnectReason,
  WASocket,
  fetchLatestWaWebVersion,
  jidNormalizedUser,
  proto,
  downloadMediaMessage,
} from "@whiskeysockets/baileys"
import type {
  BinaryNode,
  ChatUpdate,
  ConnectionState,
  WACallEvent,
  WAMessage,
  WAMessageUpdate,
} from "@whiskeysockets/baileys"
import makeWASocket from "@whiskeysockets/baileys"
import { Boom } from "@hapi/boom"
import { PrismaClientKnownRequestError } from "@prisma/client/runtime/client"
import { prisma } from "./db"
import type { TransactionClient } from "./db/transaction-client"
import { phoneLookupCandidates } from "@/lib/shared/phone"
import { Direction, MessageStatus, Provider, TimelineEntityType } from "@/lib/shared/prisma-enums"
import { emitEvent, recordTimelineEvent } from "./events"
import { ensureLeadSource } from "./lead-sources"
import { createQueue } from "./queue"
import { findContactByPhoneCandidates, findLinkedContactId, restoreContactOnInbound } from "./services/contact/contact.repository"
import { ensureLeadForConversation } from "./services/inbox-lead-bridge"
import { broadcastToWorkspace } from "./realtime"
import {
  getPrismaAuthState,
  inspectWhatsAppAuthState,
  isWhatsAppAuthStateCorruptError,
  type WhatsAppAuthStateHandle,
} from "./whatsapp-auth-state"
import { logger } from "./logger"
import { notifyIntegrationActivity } from "./monitoring/activity-alerts"
import { invalidateConversationsCache } from "./cache/workspace-cache"
import { uploadMediaBufferToR2, uploadRemoteMediaToR2 } from "./media-storage"
import {
  markOutboundMessagesRead,
  resetConversationUnreadCount,
  resetConversationUnreadCountByConversationId,
} from "./inbox/read-state"
import { startConversationSla, stopConversationSla } from "./inbox/conversation-sla"
import { moveLastMessageAtForward } from "./inbox/last-message-at"
import {
  describeWhatsAppDisconnectReason,
  isTerminalWhatsAppDisconnect,
  isTransientWhatsAppMediaAckStreamError,
  parseWhatsAppDisconnectErrorData,
} from "./whatsapp/disconnect-policy"
import { getWhatsAppPhoneFromJid, isWhatsAppLidJid, resolveWhatsAppPhone } from "./whatsapp/jid"
import { describeWhatsAppWebMessage } from "./whatsapp/message-text"
import {
  WHATSAPP_SOCKET_LEASE_RENEW_INTERVAL_MS,
  WHATSAPP_SOCKET_LEASE_TTL_MS,
  acquireWhatsAppSocketLease,
  releaseWhatsAppSocketLease,
} from "./whatsapp/socket-lease"

interface WhatsAppSendResult {
  key: {
    id: string
  }
}

export type SimulateIncomingWhatsAppWebMessageInput = {
  workspaceId: string
  channelAccountId: string
  senderJid: string
  senderName: string | null
  text: string
  externalMessageId: string
  messageAt: Date
  avatarUrl: string | null
}

export type SimulateIncomingWhatsAppWebMessageResult = {
  conversationId: string
  contactId: string
  messageId: string
  deduped: boolean
}

const activeClients = new Map<string, WASocket>()
const pendingClients = new Map<string, WASocket>()
/** Ishga tushayotgan (await ichidagi) startlar — map ga await dan OLDIN yoziladi. */
const startingClients = new Map<string, Promise<WASocket | null>>()
const reconnectTimers = new Map<string, NodeJS.Timeout>()
const reconnectAttempts = new Map<string, number>()
/**
 * Har bir ataylab to'xtatish (disconnect / shutdown / lease yo'qotish) avlodni oshiradi.
 * Eski start, handler va reconnect timerlari o'z avlodini solishtirib, eskirgan bo'lsa to'xtaydi.
 */
const clientGenerations = new Map<string, number>()
const authStateHandles = new Map<string, WhatsAppAuthStateHandle>()
const leaseRenewalTimers = new Map<string, NodeJS.Timeout>()
const accountStatusCache = new Map<string, { status: string | null; expiresAt: number }>()
let acceptingNewClients = true

const WA_VERSION_CACHE_TTL_MS = 6 * 60 * 60 * 1000
const WHATSAPP_RECONNECT_BASE_DELAY_MS = 5_000
const WHATSAPP_RECONNECT_MAX_DELAY_MS = 2 * 60 * 1000
/** Shuncha urinishdan keyin monitoringga bir marta xabar beriladi; qayta urinish to'xtamaydi. */
const WHATSAPP_RECONNECT_MAX_ATTEMPTS = readPositiveIntegerEnv("WHATSAPP_RECONNECT_MAX_ATTEMPTS", 10)
/** lastSyncAt bo'lmasa, reconnect da kelgan ("append") xabarlar uchun orqaga qarash oynasi. */
const WHATSAPP_APPEND_FALLBACK_WINDOW_MS = 24 * 60 * 60 * 1000
const WHATSAPP_ACCOUNT_STATUS_CACHE_TTL_MS = 10_000
/** Foydalanuvchi uzgan (soft disconnect) akkaunt: hech qachon boot/reconnect/inbound qilinmaydi. */
const DISCONNECTED_ACCOUNT_STATUS = "disconnected"
// Har bir ulanish urinishi "connecting" yozadi; ro'yxatdan o'tmagan creds boot'da baribir o'tkazib yuboriladi.
const RESTORABLE_SESSION_STATUSES = ["connected", "reconnecting", "connecting", "qr_ready", "error"]

let cachedWaVersion: [number, number, number] | null = null
let cachedWaVersionAt = 0

function readPositiveIntegerEnv(name: string, fallback: number): number {
  const parsed = Number.parseInt(process.env[name]?.trim() ?? "", 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

async function getWhatsAppWebVersion(): Promise<[number, number, number] | undefined> {
  if (cachedWaVersion && Date.now() - cachedWaVersionAt < WA_VERSION_CACHE_TTL_MS) {
    return cachedWaVersion
  }

  try {
    const result = await fetchLatestWaWebVersion({
      signal: AbortSignal.timeout(10000),
    })

    const version = result.version
    if (Array.isArray(version) && version.length === 3) {
      cachedWaVersion = [version[0], version[1], version[2]]
      cachedWaVersionAt = Date.now()
      logger.info({ version: cachedWaVersion }, "[whatsapp] using WA web version")
      return cachedWaVersion
    }
  } catch (error) {
    logger.warn({ err: error }, "[whatsapp] failed to fetch latest WA web version, using bundled fallback")
  }

  return undefined
}

function getClientGeneration(channelAccountId: string): number {
  return clientGenerations.get(channelAccountId) ?? 0
}

function isStaleGeneration(channelAccountId: string, generation: number): boolean {
  return getClientGeneration(channelAccountId) !== generation
}

function bumpClientGeneration(channelAccountId: string): void {
  clientGenerations.set(channelAccountId, getClientGeneration(channelAccountId) + 1)
}

async function readChannelAccountStatus(
  channelAccountId: string,
  options?: { fresh?: boolean }
): Promise<string | null> {
  const now = Date.now()
  if (!options?.fresh) {
    const cached = accountStatusCache.get(channelAccountId)
    if (cached && cached.expiresAt > now) return cached.status
  }

  const account = await prisma.channelAccount.findUnique({
    where: { id: channelAccountId },
    select: { status: true },
  })
  const status = account?.status ?? null
  accountStatusCache.set(channelAccountId, { status, expiresAt: now + WHATSAPP_ACCOUNT_STATUS_CACHE_TTL_MS })
  return status
}

/** Inbound uchun: akkaunt o'chirilgan yoki uzilgan bo'lsa true. DB xatosida fail-open (false). */
async function isChannelAccountDisconnected(channelAccountId: string): Promise<boolean> {
  try {
    const status = await readChannelAccountStatus(channelAccountId)
    return status === null || status === DISCONNECTED_ACCOUNT_STATUS
  } catch (error) {
    logger.warn({ err: error, channelAccountId }, "[whatsapp] failed to read channel account status")
    return false
  }
}

type LiveSessionStatusUpdate = {
  status?: string
  qrCode?: string | null
  connectedJid?: string
  connectedName?: string
  lastSyncAt?: Date
}

type LiveAccountStatusUpdate = {
  status: string
  name?: string
}

/**
 * Socket hayotiy siklidagi status yozuvlari. Foydalanuvchi uzgan (status="disconnected")
 * akkauntni hech qachon "tiriltirmaydi" (connecting/reconnecting/connected qilmaydi).
 */
async function writeLiveWhatsAppStatus(
  channelAccountId: string,
  session: LiveSessionStatusUpdate | null,
  account: LiveAccountStatusUpdate | null
): Promise<void> {
  const writes: Promise<unknown>[] = []
  if (session) {
    writes.push(
      prisma.whatsAppSession.updateMany({
        where: {
          channelAccountId,
          channelAccount: { is: { status: { not: DISCONNECTED_ACCOUNT_STATUS } } },
        },
        data: session,
      })
    )
  }
  if (account) {
    writes.push(
      prisma.channelAccount.updateMany({
        where: { id: channelAccountId, status: { not: DISCONNECTED_ACCOUNT_STATUS } },
        data: account,
      })
    )
  }

  const results = await Promise.allSettled(writes)
  for (const result of results) {
    if (result.status === "rejected") {
      logger.warn({ err: result.reason, channelAccountId }, "[whatsapp] failed to persist connection status")
    }
  }
  accountStatusCache.delete(channelAccountId)
}

type WhatsAppClientCallbacks = {
  onConnected?: (jid: string, name: string) => void
  onDisconnected?: () => void
}

type StartWhatsAppClientOptions = WhatsAppClientCallbacks & {
  /** Boot/reconnect: lease boshqa instance da bo'lsa, lease TTL dan keyin qayta urinish. */
  retryWhenLeaseHeld: boolean
}

type WhatsAppSocketContext = {
  sock: WASocket
  channelAccountId: string
  workspaceId: string
  generation: number
  auth: WhatsAppAuthStateHandle
  callbacks: WhatsAppClientCallbacks
}

/**
 * Akkaunt uchun Baileys socketini ishga tushiradi (yoki mavjudini qaytaradi).
 * `null` — bu jarayonda socket ishga tushirilmasligi kerak: akkaunt foydalanuvchi tomonidan
 * uzilgan, socket lease i boshqa instance da yoki servis to'xtatilmoqda.
 */
export function createWhatsAppClient(
  channelAccountId: string,
  workspaceId: string,
  onConnected?: (jid: string, name: string) => void,
  onDisconnected?: () => void
): Promise<WASocket | null> {
  return ensureWhatsAppClient(channelAccountId, workspaceId, {
    onConnected,
    onDisconnected,
    retryWhenLeaseHeld: false,
  })
}

function ensureWhatsAppClient(
  channelAccountId: string,
  workspaceId: string,
  options: StartWhatsAppClientOptions
): Promise<WASocket | null> {
  const existing = activeClients.get(channelAccountId) ?? pendingClients.get(channelAccountId)
  if (existing) return Promise.resolve(existing)

  const inFlight = startingClients.get(channelAccountId)
  if (inFlight) return inFlight

  // Sinxron ro'yxatdan o'tkaziladi (hech qanday await dan oldin): parallel chaqiruvlar
  // bitta startni bo'lishadi va bitta akkaunt uchun ikkita socket ochilmaydi.
  const generation = getClientGeneration(channelAccountId)
  const start: Promise<WASocket | null> = startWhatsAppClient(
    channelAccountId,
    workspaceId,
    generation,
    options
  ).finally(() => {
    if (startingClients.get(channelAccountId) === start) {
      startingClients.delete(channelAccountId)
    }
  })
  startingClients.set(channelAccountId, start)
  return start
}

async function startWhatsAppClient(
  channelAccountId: string,
  workspaceId: string,
  generation: number,
  options: StartWhatsAppClientOptions
): Promise<WASocket | null> {
  if (!acceptingNewClients) {
    logger.info({ channelAccountId }, "[whatsapp] service is shutting down; client start skipped")
    return null
  }

  const accountStatus = await readChannelAccountStatus(channelAccountId, { fresh: true })
  if (accountStatus === null) {
    throw new Error("WhatsApp channel account not found")
  }
  if (accountStatus === DISCONNECTED_ACCOUNT_STATUS) {
    logger.info({ channelAccountId }, "[whatsapp] channel account is disconnected; client start skipped")
    if (!isStaleGeneration(channelAccountId, generation)) {
      clearWhatsAppReconnect(channelAccountId)
      await releaseLeaseLocally(channelAccountId)
    }
    return null
  }
  if (isStaleGeneration(channelAccountId, generation)) return null

  const lease = await acquireWhatsAppSocketLease(channelAccountId)
  if (lease === "held_by_other") {
    logger.warn(
      { channelAccountId },
      "[whatsapp] socket lease is held by another instance; not starting a second socket"
    )
    if (options.retryWhenLeaseHeld && !isStaleGeneration(channelAccountId, generation)) {
      scheduleWhatsAppReconnect(channelAccountId, workspaceId, {
        countAttempt: false,
        delayMs: WHATSAPP_SOCKET_LEASE_TTL_MS + Math.floor(Math.random() * 5_000),
      })
    }
    return null
  }
  if (lease === "unavailable") {
    // Fail-open: Redis uzilishi WhatsApp kanalini to'xtatmasligi kerak (odatda bitta instance).
    logger.warn({ channelAccountId }, "[whatsapp] redis unavailable; starting socket without owner lease")
  }
  if (isStaleGeneration(channelAccountId, generation) || !acceptingNewClients) return null
  startLeaseRenewal(channelAccountId)

  let auth: WhatsAppAuthStateHandle
  let waVersion: [number, number, number] | undefined
  let previousLastSyncAt: Date | null = null
  try {
    const session = await prisma.whatsAppSession.findUnique({
      where: { channelAccountId },
      select: { lastSyncAt: true },
    })
    previousLastSyncAt = session?.lastSyncAt ?? null
    auth = await getPrismaAuthState(channelAccountId)
    waVersion = await getWhatsAppWebVersion()
  } catch (error) {
    if (!isStaleGeneration(channelAccountId, generation)) {
      await releaseLeaseLocally(channelAccountId)
    }
    throw error
  }

  if (isStaleGeneration(channelAccountId, generation) || !acceptingNewClients) {
    await auth.close().catch(() => {})
    return null
  }

  const sock = makeWASocket({
    auth: auth.state,
    printQRInTerminal: false,
    browser: Browsers.ubuntu("Chrome"),
    version: waVersion,
    // CRM "onlayn" ko'rinsa, WhatsApp xodimning telefoniga bildirishnoma yubormay qo'yadi.
    markOnlineOnConnect: false,
  })

  // keep a reference while pairing/connecting so it doesn't get GC'd
  pendingClients.set(channelAccountId, sock)
  authStateHandles.set(channelAccountId, auth)

  const context: WhatsAppSocketContext = {
    sock,
    channelAccountId,
    workspaceId,
    generation,
    auth,
    callbacks: { onConnected: options.onConnected, onDisconnected: options.onDisconnected },
  }

  sock.ev.on("creds.update", () => {
    auth.saveCreds().catch((error: unknown) => {
      logger.error({ err: error, channelAccountId }, "[whatsapp] failed to persist creds")
    })
  })

  sock.ev.on("connection.update", (update) => {
    handleConnectionUpdate(context, update).catch((error: unknown) => {
      logger.error({ err: error, channelAccountId }, "[whatsapp] connection.update handler failed")
    })
  })

  // Socket yaratilishi bilan ro'yxatdan o'tkaziladi: "open" dan keyingi await lar paytida
  // keladigan offline ("append") xabarlar yo'qolmasligi uchun.
  setupMessageHandler(sock, channelAccountId, workspaceId, {
    generation,
    appendCutoff: previousLastSyncAt ?? new Date(Date.now() - WHATSAPP_APPEND_FALLBACK_WINDOW_MS),
  })

  return sock
}

async function handleConnectionUpdate(
  context: WhatsAppSocketContext,
  update: Partial<ConnectionState>
): Promise<void> {
  const { sock, channelAccountId, workspaceId, generation, callbacks } = context
  if (isStaleGeneration(channelAccountId, generation)) return

  const { connection, lastDisconnect, qr } = update

  if (update.receivedPendingNotifications) {
    // Uzilgan paytdagi xabarlar endi keldi. Bu vaqt "open" da yozilsa, ular kelguncha uzilgan
    // socketdan keyingi ulanish ularni eski deb tashlab yuborardi.
    await writeLiveWhatsAppStatus(channelAccountId, { lastSyncAt: new Date() }, null)
  }

  if (qr) {
    logger.info({ channelAccountId }, "[whatsapp] new qr code generated")
    await writeLiveWhatsAppStatus(
      channelAccountId,
      { status: "qr_ready", qrCode: qr },
      { status: "connecting" }
    )
  }

  if (connection === "connecting" && !qr) {
    await prisma.whatsAppSession
      .updateMany({
        where: {
          channelAccountId,
          status: { not: "qr_ready" },
          channelAccount: { is: { status: { not: DISCONNECTED_ACCOUNT_STATUS } } },
        },
        data: { status: "connecting" },
      })
      .catch(() => {})
  }

  if (connection === "close") {
    const disconnectError = lastDisconnect?.error as Boom | undefined
    const statusCode = disconnectError?.output?.statusCode
    const errorData = parseWhatsAppDisconnectErrorData(disconnectError?.data)
    const isTransientStreamError = isTransientWhatsAppMediaAckStreamError(errorData)
    const isReplaced = statusCode === DisconnectReason.connectionReplaced
    const currentSession = await prisma.whatsAppSession.findUnique({
      where: { channelAccountId },
      select: { status: true, qrCode: true },
    }).catch(() => null)
    const isQrPairingSession =
      currentSession?.status === "qr_ready" && typeof currentSession.qrCode === "string"
    const isQrPairingExhausted =
      isQrPairingSession &&
      (
        statusCode === DisconnectReason.timedOut ||
        statusCode === DisconnectReason.badSession
      )
    const shouldReconnect =
      !isQrPairingExhausted && !isTerminalWhatsAppDisconnect(statusCode, errorData)

    if (isTransientStreamError) {
      logger.warn(
        { channelAccountId, statusCode, errorData },
        "[whatsapp] transient media ack stream error detected; reconnecting instead of disconnecting session"
      )
    } else if (isReplaced) {
      logger.warn(
        { channelAccountId },
        "[whatsapp] sessiya boshqa qurilma/sessiya bilan almashtirildi (replaced). Telefonda Ulangan qurilmalarni tekshiring va kerak bo'lsa CRM ni qayta ulang."
      )
    } else if (statusCode === DisconnectReason.multideviceMismatch) {
      logger.warn(
        { channelAccountId },
        "[whatsapp] multi-device mismatch aniqlandi, sessiyani qayta ulash kerak."
      )
    }

    logger.info({
        channelAccountId,
        shouldReconnect,
        statusCode,
        transientStreamError: isTransientStreamError,
        errorData,
      }, "[whatsapp] connection closed")

    if (pendingClients.get(channelAccountId) === sock) pendingClients.delete(channelAccountId)
    if (activeClients.get(channelAccountId) === sock) activeClients.delete(channelAccountId)
    if (authStateHandles.get(channelAccountId) === context.auth) authStateHandles.delete(channelAccountId)

    // Await lar paytida ataylab to'xtatilgan bo'lsa (disconnect/shutdown) — reconnect qilmaymiz.
    if (isStaleGeneration(channelAccountId, generation)) return

    if (isQrPairingExhausted) {
      clearWhatsAppReconnect(channelAccountId)
      await releaseLeaseLocally(channelAccountId)
      await markWhatsAppQrExpired(channelAccountId)
      logger.info(
        { channelAccountId, statusCode },
        "[whatsapp] QR pairing expired; reconnect loop stopped until user requests a new QR"
      )
      callbacks.onDisconnected?.()
      return
    }

    if (shouldReconnect) {
      // Lease saqlanadi (renewal davom etadi) — reconnect shu instance da bo'ladi.
      await markWhatsAppReconnecting(channelAccountId)
      if (isStaleGeneration(channelAccountId, generation)) return
      scheduleWhatsAppReconnect(channelAccountId, workspaceId)
    } else {
      clearWhatsAppReconnect(channelAccountId)
      await releaseLeaseLocally(channelAccountId)

      await prisma.whatsAppSession
        .update({
          where: { channelAccountId },
          data: { status: "disconnected", qrCode: null },
        })
        .catch(() => {})

      await prisma.channelAccount
        .update({
          where: { id: channelAccountId },
          data: { status: "disconnected" },
        })
        .catch(() => {})
      accountStatusCache.delete(channelAccountId)

      if (currentSession?.status !== "disconnected") {
        void notifyIntegrationActivity({
          event: "session_expired",
          provider: "whatsapp",
          channelAccountId,
          workspaceId,
          status: "disconnected",
          reason: describeWhatsAppDisconnectReason(statusCode),
        }).catch((error: unknown) => {
          logger.warn({ err: error, channelAccountId }, "[monitoring-bot] failed to report WhatsApp disconnect")
        })
      }

      callbacks.onDisconnected?.()
    }

    return
  }

  if (connection === "open") {
    logger.info({ channelAccountId }, "[whatsapp] connected")

    if (pendingClients.get(channelAccountId) === sock) pendingClients.delete(channelAccountId)
    activeClients.set(channelAccountId, sock)
    clearWhatsAppReconnect(channelAccountId)

    const [previousSession, accountStatus] = await Promise.all([
      prisma.whatsAppSession.findUnique({
        where: { channelAccountId },
        select: { status: true },
      }).catch(() => null),
      readChannelAccountStatus(channelAccountId, { fresh: true }).catch(() => undefined),
    ])

    if (isStaleGeneration(channelAccountId, generation)) return

    if (accountStatus === null || accountStatus === DISCONNECTED_ACCOUNT_STATUS) {
      logger.warn(
        { channelAccountId, accountStatus },
        "[whatsapp] socket opened for a disconnected/removed account; closing it"
      )
      await stopWhatsAppClientLocally(channelAccountId, { releaseLease: true, authMode: "close" })
      return
    }

    const me = sock.user
    const jid = me?.id || ""
    const name = me?.name || me?.verifiedName || jid.split("@")[0]

    await writeLiveWhatsAppStatus(
      channelAccountId,
      {
        status: "connected",
        connectedJid: jid,
        connectedName: name,
        qrCode: null,
      },
      { status: "connected", name: `WhatsApp (${name})` }
    )

    if (previousSession?.status !== "connected") {
      void notifyIntegrationActivity({
        event: "connected",
        provider: "whatsapp",
        channelAccountId,
        workspaceId,
        status: "connected",
        reason: "whatsapp_session_connected",
      }).catch((error: unknown) => {
        logger.warn({ err: error, channelAccountId }, "[monitoring-bot] failed to report WhatsApp connect")
      })
    }

    callbacks.onConnected?.(jid, name)
  }
}

async function reconnectWhatsApp(channelAccountId: string, workspaceId: string): Promise<void> {
  try {
    await ensureWhatsAppClient(channelAccountId, workspaceId, { retryWhenLeaseHeld: true })
  } catch (error) {
    if (isWhatsAppAuthStateCorruptError(error)) {
      logger.error(
        { err: error, channelAccountId },
        "[whatsapp] auth state unreadable; reconnect stopped until the account is re-paired"
      )
      clearWhatsAppReconnect(channelAccountId)
      return
    }
    logger.error({ err: error, channelAccountId }, "[whatsapp] reconnect failed")
    scheduleWhatsAppReconnect(channelAccountId, workspaceId)
  }
}

async function markWhatsAppReconnecting(channelAccountId: string): Promise<void> {
  await writeLiveWhatsAppStatus(
    channelAccountId,
    { status: "reconnecting", qrCode: null },
    { status: "reconnecting" }
  )
}

function scheduleWhatsAppReconnect(
  channelAccountId: string,
  workspaceId: string,
  options: { countAttempt?: boolean; delayMs?: number } = {}
): void {
  if (!acceptingNewClients) return
  if (reconnectTimers.has(channelAccountId)) return

  let delayMs: number
  if (options.countAttempt === false) {
    delayMs = options.delayMs ?? WHATSAPP_RECONNECT_BASE_DELAY_MS
    logger.info({ channelAccountId, delayMs }, "[whatsapp] client start retry scheduled")
  } else {
    const nextAttempt = (reconnectAttempts.get(channelAccountId) ?? 0) + 1
    if (nextAttempt === WHATSAPP_RECONNECT_MAX_ATTEMPTS + 1) {
      reportWhatsAppReconnectExhausted(channelAccountId, workspaceId, nextAttempt - 1)
    }
    reconnectAttempts.set(channelAccountId, nextAttempt)
    delayMs = Math.min(
      WHATSAPP_RECONNECT_BASE_DELAY_MS * 2 ** Math.min(nextAttempt - 1, 6),
      WHATSAPP_RECONNECT_MAX_DELAY_MS
    )
    logger.warn(
      { channelAccountId, attempt: nextAttempt, maxAttempts: WHATSAPP_RECONNECT_MAX_ATTEMPTS, delayMs },
      "[whatsapp] reconnect scheduled"
    )
  }

  const generation = getClientGeneration(channelAccountId)
  const timer: NodeJS.Timeout = setTimeout(() => {
    if (reconnectTimers.get(channelAccountId) === timer) reconnectTimers.delete(channelAccountId)
    if (isStaleGeneration(channelAccountId, generation) || !acceptingNewClients) return
    void reconnectWhatsApp(channelAccountId, workspaceId)
  }, delayMs)
  reconnectTimers.set(channelAccountId, timer)
}

function reportWhatsAppReconnectExhausted(
  channelAccountId: string,
  workspaceId: string,
  attempts: number
): void {
  logger.error(
    { channelAccountId, attempts },
    "[whatsapp] still offline after repeated reconnects; retrying at the maximum delay"
  )
  void notifyIntegrationActivity({
    event: "session_expired",
    provider: "whatsapp",
    channelAccountId,
    workspaceId,
    status: "reconnecting",
    reason: "whatsapp_reconnect_exhausted",
  }).catch((error: unknown) => {
    logger.warn({ err: error, channelAccountId }, "[monitoring-bot] failed to report WhatsApp reconnect exhaustion")
  })
}

function clearWhatsAppReconnect(channelAccountId: string): void {
  const timer = reconnectTimers.get(channelAccountId)
  if (timer) {
    clearTimeout(timer)
    reconnectTimers.delete(channelAccountId)
  }
  reconnectAttempts.delete(channelAccountId)
}

function startLeaseRenewal(channelAccountId: string): void {
  if (leaseRenewalTimers.has(channelAccountId)) return
  const timer = setInterval(() => {
    void renewWhatsAppSocketLease(channelAccountId)
  }, WHATSAPP_SOCKET_LEASE_RENEW_INTERVAL_MS)
  timer.unref?.()
  leaseRenewalTimers.set(channelAccountId, timer)
}

function stopLeaseRenewal(channelAccountId: string): void {
  const timer = leaseRenewalTimers.get(channelAccountId)
  if (timer) {
    clearInterval(timer)
    leaseRenewalTimers.delete(channelAccountId)
  }
}

async function releaseLeaseLocally(channelAccountId: string): Promise<void> {
  stopLeaseRenewal(channelAccountId)
  await releaseWhatsAppSocketLease(channelAccountId)
}

async function renewWhatsAppSocketLease(channelAccountId: string): Promise<void> {
  try {
    const result = await acquireWhatsAppSocketLease(channelAccountId)
    // "unavailable" → fail-open: socket ishlashda davom etadi, Redis qaytganda qayta egallanadi.
    if (result !== "held_by_other") return
    if (!leaseRenewalTimers.has(channelAccountId)) return

    logger.error(
      { channelAccountId },
      "[whatsapp] socket lease was taken over by another instance; stopping the local socket"
    )
    await stopWhatsAppClientLocally(channelAccountId, { releaseLease: false, authMode: "close" })
  } catch (error) {
    logger.warn({ err: error, channelAccountId }, "[whatsapp] socket lease renewal failed")
  }
}

function endSocketWithoutLogout(client: WASocket, channelAccountId: string): void {
  try {
    // Listenerlar avval olib tashlanadi: end() "close" chiqaradi va u reconnect/status
    // yozuvlarini ishga tushirmasligi kerak. logout() CHAQIRILMAYDI — creds saqlanadi.
    client.ev.removeAllListeners("connection.update")
    client.ev.removeAllListeners("creds.update")
    client.end(undefined)
  } catch (error) {
    logger.debug({ err: error, channelAccountId }, "[whatsapp] failed to end client")
  }
}

const WHATSAPP_LOGOUT_TIMEOUT_MS = 5_000

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), timeoutMs)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

/** CRM ni telefondagi "Ulangan qurilmalar" ro'yxatidan chiqaradi; xato to'xtatishga xalaqit bermaydi. */
async function logoutLinkedDevice(client: WASocket, channelAccountId: string): Promise<void> {
  try {
    await withTimeout(client.logout(), WHATSAPP_LOGOUT_TIMEOUT_MS, "WhatsApp logout timed out")
  } catch (error) {
    logger.warn({ err: error, channelAccountId }, "[whatsapp] failed to log out the linked device")
  }
}

type StopWhatsAppClientOptions = {
  releaseLease: boolean
  /** "close": navbatdagi auth yozuvlarini tugatib, keyingilarini o'chiradi; "flush": faqat kutadi. */
  authMode: "close" | "flush"
  /** Sessiya kalitlari o'chiriladi: qurilma telefondagi ro'yxatdan ham chiqadi. */
  logout?: boolean
}

/** Mahalliy socketni DB statusiga tegmasdan to'xtatadi (reconnect timer, lease, auth yozuvlari bilan). */
async function stopWhatsAppClientLocally(
  channelAccountId: string,
  options: StopWhatsAppClientOptions
): Promise<void> {
  bumpClientGeneration(channelAccountId)
  clearWhatsAppReconnect(channelAccountId)
  startingClients.delete(channelAccountId)
  accountStatusCache.delete(channelAccountId)

  const sockets = new Set<WASocket>()
  const active = activeClients.get(channelAccountId)
  const pending = pendingClients.get(channelAccountId)
  if (active) sockets.add(active)
  if (pending) sockets.add(pending)
  activeClients.delete(channelAccountId)
  pendingClients.delete(channelAccountId)
  // Logout kutilayotganda yangi ulanish boshlanishi mumkin: uning auth va lease'iga tegilmaydi.
  const auth = authStateHandles.get(channelAccountId)
  authStateHandles.delete(channelAccountId)
  stopLeaseRenewal(channelAccountId)

  for (const client of sockets) {
    if (options.logout) await logoutLinkedDevice(client, channelAccountId)
    endSocketWithoutLogout(client, channelAccountId)
  }

  if (auth) {
    try {
      await (options.authMode === "close" ? auth.close() : auth.flush())
    } catch (error) {
      logger.warn({ err: error, channelAccountId }, "[whatsapp] failed to flush auth state while stopping client")
    }
  }

  if (options.releaseLease && !leaseRenewalTimers.has(channelAccountId)) {
    await releaseWhatsAppSocketLease(channelAccountId)
  }
}

type InboxCallType = "outgoing" | "incoming" | "missed" | "declined" | "canceled"

/** Suhbatga yoziladigan xabar. Faqat JSON qiymatlar: saqlanmasa Redis navbati orqali qayta yoziladi. */
export type WhatsAppWebMessageInput = {
  workspaceId: string
  channelAccountId: string
  /** Mijozning ma'lum manzillari; birinchisi — xabar kelgan manzil. */
  chatIds: string[]
  /** Telefondan (CRM dan tashqarida) yozilgan javob. */
  isOutgoing: boolean
  externalMessageId: string
  messageAt: string
  pushName: string | null
  text: string
  mediaUrl: string | null
  mediaType: string | null
  callType: InboxCallType | null
  callDurationSeconds: number | null
}

/** Bazaga yozilmagan xabarlar; ularni workers/worker.ts qayta saqlaydi. */
export const WHATSAPP_INCOMING_RETRY_QUEUE = "whatsapp-incoming-retry"
const incomingRetryQueue = createQueue<WhatsAppWebMessageInput>(WHATSAPP_INCOMING_RETRY_QUEUE)
const INCOMING_RETRY_DELAY_MS = 5_000
/** Navbatning kechikishlari bilan taxminan 20 daqiqa: baza qayta ishga tushishiga yetadi. */
const INCOMING_RETRY_MAX_ATTEMPTS = 10

const MISSED_CALL_STUB_TYPES = new Set<number>([
  proto.WebMessageInfo.StubType.CALL_MISSED_VOICE,
  proto.WebMessageInfo.StubType.CALL_MISSED_VIDEO,
  proto.WebMessageInfo.StubType.CALL_MISSED_GROUP_VOICE,
  proto.WebMessageInfo.StubType.CALL_MISSED_GROUP_VIDEO,
])

function buildCallText(callType: InboxCallType, isVideo: boolean): string {
  const callLabel = isVideo ? "video qo'ng'iroq" : "qo'ng'iroq"
  if (callType === "missed") return `O'tkazib yuborilgan ${callLabel}`
  if (callType === "declined") return `Rad etilgan ${callLabel}`
  if (callType === "canceled") return `Bekor qilingan ${callLabel}`
  if (callType === "outgoing") return `Chiquvchi ${callLabel}`
  return `Kiruvchi ${callLabel}`
}

function parseWhatsAppTimestamp(value: unknown): Date {
  const timestampSec = Number(value)
  if (!Number.isFinite(timestampSec) || timestampSec <= 0) return new Date()
  return new Date(timestampSec * 1000)
}

type IncomingWhatsAppMedia = {
  kind: string
  /** Yuklab olish uchun o'ramsiz ko'rinish: Baileys har bir o'ramni ocholmaydi. */
  message: proto.IMessage
  mimeType: string
  fileName?: string | null
  text: string
}

function readWhatsAppMedia(message: proto.IMessage): IncomingWhatsAppMedia | null {
  const { imageMessage, audioMessage, documentMessage, stickerMessage } = message
  // ptvMessage — yumaloq video.
  const videoMessage = message.videoMessage ?? message.ptvMessage

  if (imageMessage) {
    return {
      kind: "image",
      message: { imageMessage },
      mimeType: imageMessage.mimetype || "image/jpeg",
      text: imageMessage.caption || "[Image]",
    }
  }
  if (videoMessage) {
    return {
      kind: "video",
      message: { videoMessage },
      mimeType: videoMessage.mimetype || "video/mp4",
      text: videoMessage.caption || "[Video]",
    }
  }
  if (audioMessage) {
    return {
      kind: "audio",
      message: { audioMessage },
      mimeType: audioMessage.mimetype || "audio/ogg",
      text: "[Audio]",
    }
  }
  if (documentMessage) {
    return {
      kind: "document",
      message: { documentMessage },
      mimeType: documentMessage.mimetype || "application/octet-stream",
      fileName: documentMessage.fileName,
      text: documentMessage.caption || documentMessage.fileName || "[Document]",
    }
  }
  if (stickerMessage) {
    return {
      kind: "sticker",
      message: { stickerMessage },
      mimeType: stickerMessage.mimetype || "image/webp",
      text: "[Sticker]",
    }
  }
  return null
}

const MEDIA_DOWNLOAD_ATTEMPTS = 3
const MEDIA_DOWNLOAD_TIMEOUT_MS = 60_000

async function downloadWhatsAppMediaBuffer(sock: WASocket, source: WAMessage): Promise<Buffer> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await withTimeout(
        downloadMediaMessage(source, "buffer", {}),
        MEDIA_DOWNLOAD_TIMEOUT_MS,
        "WhatsApp media download timed out"
      )
    } catch (error) {
      if (attempt >= MEDIA_DOWNLOAD_ATTEMPTS) throw error
      const statusCode = (error as Boom | undefined)?.output?.statusCode
      if (statusCode === 404 || statusCode === 410) {
        // Fayl WhatsApp serveridan o'chgan: telefon uni qayta yuklaydi va `source` yangi havola oladi.
        // downloadMediaMessage'ning o'z `reuploadRequest`i bu Baileys versiyasida ishga tushmaydi.
        await withTimeout(
          sock.updateMediaMessage(source),
          MEDIA_DOWNLOAD_TIMEOUT_MS,
          "WhatsApp media re-upload timed out"
        )
      } else {
        await new Promise((resolve) => setTimeout(resolve, attempt * 1_000))
      }
    }
  }
}

async function downloadIncomingWhatsAppMedia(
  sock: WASocket,
  msg: WAMessage,
  media: IncomingWhatsAppMedia,
  context: {
    workspaceId: string
    channelAccountId: string
    externalMessageId: string
  }
): Promise<{ mediaUrl: string; mediaType: string } | null> {
  try {
    const buffer = await downloadWhatsAppMediaBuffer(sock, { ...msg, message: media.message })
    const mediaType = media.mimeType.includes("/")
      ? media.mimeType.split(";")[0]!.trim().toLowerCase()
      : "application/octet-stream"
    const uploaded = await uploadMediaBufferToR2({
      workspaceId: context.workspaceId,
      provider: "whatsapp",
      buffer,
      mediaType,
      sourceId: context.externalMessageId,
      fileName: media.fileName,
      folder: "inbound",
    })

    return {
      mediaUrl: uploaded.url,
      mediaType: uploaded.mediaType,
    }
  } catch (error) {
    logger.error(
      {
        err: error,
        mediaKind: media.kind,
        workspaceId: context.workspaceId,
        channelAccountId: context.channelAccountId,
        externalMessageId: context.externalMessageId,
      },
      "[whatsapp] failed to download/upload media"
    )
    return null
  }
}

function sanitizeExternalImageUrl(value: string | null | undefined): string | undefined {
  if (!value || typeof value !== "string") return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined
    return trimmed
  } catch {
    return undefined
  }
}

function isDuplicatePrismaError(error: Error): boolean {
  return error instanceof PrismaClientKnownRequestError && error.code === "P2002"
}

/** P2028: interaktiv tranzaksiya ochilmadi / vaqti tugadi (masalan, pool bosimi). */
function isTransactionApiPrismaError(error: Error): boolean {
  return error instanceof PrismaClientKnownRequestError && error.code === "P2028"
}

type WhatsAppContactLookup = {
  id: string
  avatarUrl: string | null
}

type WhatsAppIdentityLookup = {
  contactId: string
  contact: WhatsAppContactLookup | null
}

type EnsureWhatsAppContactInput = {
  workspaceId: string
  chatId: string
  /** Faqat `@s.whatsapp.net` JID dan olingan raqam; LID (`@lid`) chatlar uchun null. */
  phone: string | null
  contactName: string
  avatarUrl?: string | null
  logSource: "whatsapp" | "whatsapp-load-test"
}

type PersistedWhatsAppMessage = {
  id: string
  externalMessageId: string | null
  text: string
  mediaUrl: string | null
  mediaType: string | null
  direction: Direction
  createdAt: Date
  callType: string | null
  callDurationSeconds: number | null
}

type CreateWhatsAppMessageInput = {
  workspaceId: string
  conversationId: string
  direction: Direction
  externalMessageId: string
  text: string
  createdAt: Date
  mediaUrl?: string | null
  mediaType?: string | null
  callType?: InboxCallType | null
  callDurationSeconds?: number | null
}

const WHATSAPP_MESSAGE_SELECT = {
  id: true,
  externalMessageId: true,
  text: true,
  mediaUrl: true,
  mediaType: true,
  direction: true,
  createdAt: true,
  callType: true,
  callDurationSeconds: true,
} as const

async function findWhatsAppIdentityByExternalId(
  workspaceId: string,
  chatId: string
): Promise<WhatsAppIdentityLookup | null> {
  return prisma.contactIdentity.findUnique({
    where: {
      workspaceId_provider_externalId: {
        workspaceId,
        provider: Provider.whatsapp,
        externalId: chatId,
      },
    },
    select: {
      contactId: true,
      contact: {
        select: {
          id: true,
          avatarUrl: true,
        },
      },
    },
  })
}

async function findWhatsAppIdentityByPhone(
  workspaceId: string,
  phone: string
): Promise<WhatsAppIdentityLookup | null> {
  return prisma.contactIdentity.findFirst({
    where: {
      workspaceId,
      provider: Provider.whatsapp,
      phone: { in: phoneLookupCandidates(phone) },
    },
    select: {
      contactId: true,
      contact: {
        select: {
          id: true,
          avatarUrl: true,
        },
      },
    },
  })
}

async function updateWhatsAppContactAvatarIfMissing(
  contactId: string,
  avatarUrl: string | null | undefined,
  existingAvatarUrl: string | null | undefined,
  logSource: EnsureWhatsAppContactInput["logSource"]
): Promise<void> {
  if (!avatarUrl || existingAvatarUrl) return

  await prisma.contact
    .update({
      where: { id: contactId },
      data: { avatarUrl },
    })
    .catch((error) => {
      logger.debug({ err: error, contactId }, `[${logSource}] failed to update contact avatar`)
    })
}

async function createWhatsAppContact(
  input: EnsureWhatsAppContactInput
): Promise<WhatsAppContactLookup> {
  const leadSource = await ensureLeadSource(input.workspaceId, "whatsapp", "WhatsApp")

  try {
    return await prisma.contact.create({
      data: {
        workspaceId: input.workspaceId,
        name: input.contactName,
        phone: input.phone,
        avatarUrl: input.avatarUrl,
        leadSourceId: leadSource.id,
      },
      select: {
        id: true,
        avatarUrl: true,
      },
    })
  } catch (error) {
    if (!(error instanceof Error) || !isDuplicatePrismaError(error)) throw error
    // Telefonsiz (LID) kontaktni telefon bo'yicha qidirish boshqa telefonsiz kontaktga ulab qo'yadi.
    if (!input.phone) throw error

    const existingContact = await prisma.contact.findFirst({
      where: {
        workspaceId: input.workspaceId,
        phone: { in: phoneLookupCandidates(input.phone) },
      },
      orderBy: { deletedAt: { sort: "asc", nulls: "first" } },
      select: {
        id: true,
        avatarUrl: true,
      },
    })

    if (!existingContact) throw error

    await updateWhatsAppContactAvatarIfMissing(
      existingContact.id,
      input.avatarUrl,
      existingContact.avatarUrl,
      input.logSource
    )

    return existingContact
  }
}

async function createWhatsAppIdentityForContact(input: {
  workspaceId: string
  contactId: string
  chatId: string
  phone?: string
}): Promise<WhatsAppIdentityLookup> {
  try {
    return await prisma.contactIdentity.create({
      data: {
        workspaceId: input.workspaceId,
        contactId: input.contactId,
        provider: Provider.whatsapp,
        externalId: input.chatId,
        phone: input.phone,
      },
      select: {
        contactId: true,
        contact: {
          select: {
            id: true,
            avatarUrl: true,
          },
        },
      },
    })
  } catch (error) {
    if (!(error instanceof Error) || !isDuplicatePrismaError(error)) throw error

    const concurrentIdentity = await findWhatsAppIdentityByExternalId(input.workspaceId, input.chatId)
    if (concurrentIdentity?.contactId) return concurrentIdentity

    if (input.phone) {
      const phoneIdentity = await findWhatsAppIdentityByPhone(input.workspaceId, input.phone)
      if (phoneIdentity?.contactId) {
        return createWhatsAppIdentityForContact({
          workspaceId: input.workspaceId,
          contactId: phoneIdentity.contactId,
          chatId: input.chatId,
        })
      }
    }

    throw error
  }
}

/** LID chat va pushName yo'q bo'lsa: LID raqamini ism/telefon sifatida ko'rsatmaymiz. */
const WHATSAPP_UNKNOWN_CONTACT_NAME = "WhatsApp kontakt"

const WHATSAPP_IDENTITY_SELECT = {
  contactId: true,
  contact: {
    select: {
      id: true,
      avatarUrl: true,
    },
  },
} as const

/**
 * Tranzaksiya ichida, chat bo'yicha advisory lock ostida kontakt + identity ni topadi yoki yaratadi.
 * Bir chatdan bir vaqtda kelgan birinchi xabarlar (hatto turli jarayonlarda) ketma-ket bajariladi:
 * ikkinchisi lock da kutadi va birinchisi yaratgan identity ni qayta tekshiruvda ko'radi.
 * Bu yerda P2002 ushlanmaydi — Postgres da xatodan keyin tranzaksiya bekor bo'ladi.
 */
async function resolveWhatsAppContactLocked(
  tx: TransactionClient,
  input: EnsureWhatsAppContactInput,
  leadSourceId: string
): Promise<{ contactId: string; existingAvatarUrl: string | null }> {
  const lockKey = `${input.workspaceId}|whatsapp|${input.chatId}`
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`

  const existingIdentity = await tx.contactIdentity.findUnique({
    where: {
      workspaceId_provider_externalId: {
        workspaceId: input.workspaceId,
        provider: Provider.whatsapp,
        externalId: input.chatId,
      },
    },
    select: WHATSAPP_IDENTITY_SELECT,
  })
  if (existingIdentity?.contactId) {
    return {
      contactId: existingIdentity.contactId,
      existingAvatarUrl: existingIdentity.contact?.avatarUrl ?? null,
    }
  }

  if (input.phone) {
    const phoneIdentity = await tx.contactIdentity.findFirst({
      where: {
        workspaceId: input.workspaceId,
        provider: Provider.whatsapp,
        phone: { in: phoneLookupCandidates(input.phone) },
      },
      select: WHATSAPP_IDENTITY_SELECT,
    })
    if (phoneIdentity?.contactId) {
      // Telefon (workspaceId, provider, phone) unique — shuning uchun yangi identity telefonsiz.
      await tx.contactIdentity.create({
        data: {
          workspaceId: input.workspaceId,
          contactId: phoneIdentity.contactId,
          provider: Provider.whatsapp,
          externalId: input.chatId,
        },
        select: { id: true },
      })
      return {
        contactId: phoneIdentity.contactId,
        existingAvatarUrl: phoneIdentity.contact?.avatarUrl ?? null,
      }
    }
  }

  const existingContact = await findContactByPhoneCandidates(
    input.workspaceId,
    phoneLookupCandidates(input.phone),
    undefined,
    tx
  )

  const contact =
    existingContact ??
    (await tx.contact.create({
      data: {
        workspaceId: input.workspaceId,
        name: input.contactName,
        phone: input.phone,
        avatarUrl: input.avatarUrl,
        leadSourceId,
      },
      select: {
        id: true,
        avatarUrl: true,
      },
    }))

  await tx.contactIdentity.create({
    data: {
      workspaceId: input.workspaceId,
      contactId: contact.id,
      provider: Provider.whatsapp,
      externalId: input.chatId,
      phone: input.phone ?? undefined,
    },
    select: { id: true },
  })

  return { contactId: contact.id, existingAvatarUrl: contact.avatarUrl ?? null }
}

async function ensureWhatsAppContact(input: EnsureWhatsAppContactInput): Promise<{ contactId: string }> {
  // Tez yo'l (lock siz): ko'p hollarda identity allaqachon mavjud.
  const existingIdentity = await findWhatsAppIdentityByExternalId(input.workspaceId, input.chatId)
  if (existingIdentity?.contactId) {
    await updateWhatsAppContactAvatarIfMissing(
      existingIdentity.contactId,
      input.avatarUrl,
      existingIdentity.contact?.avatarUrl,
      input.logSource
    )
    return { contactId: existingIdentity.contactId }
  }

  try {
    // Tranzaksiyadan tashqarida: o'z P2002 tiklanishi bor va lock ni uzoq ushlab turmaslik uchun.
    const leadSource = await ensureLeadSource(input.workspaceId, "whatsapp", "WhatsApp")
    const resolved = await prisma.$transaction((tx: TransactionClient) =>
      resolveWhatsAppContactLocked(tx, input, leadSource.id)
    )
    await updateWhatsAppContactAvatarIfMissing(
      resolved.contactId,
      input.avatarUrl,
      resolved.existingAvatarUrl,
      input.logSource
    )
    return { contactId: resolved.contactId }
  } catch (error) {
    if (!(error instanceof Error) || !(isDuplicatePrismaError(error) || isTransactionApiPrismaError(error))) {
      throw error
    }
    // Lock ni ishlatmaydigan boshqa yozuvchi bilan poyga (P2002) yoki tranzaksiya ochilmadi (P2028):
    // dublikatlarga chidamli, tranzaksiyasiz yo'l g'olib yozuvlarni qayta o'qiydi.
    logger.debug(
      { err: error, workspaceId: input.workspaceId, chatId: input.chatId },
      `[${input.logSource}] locked contact resolution fell back to duplicate-tolerant path`
    )
    return ensureWhatsAppContactWithoutLock(input)
  }
}

async function ensureWhatsAppContactWithoutLock(
  input: EnsureWhatsAppContactInput
): Promise<{ contactId: string }> {
  const existingIdentity = await findWhatsAppIdentityByExternalId(input.workspaceId, input.chatId)
  if (existingIdentity?.contactId) {
    await updateWhatsAppContactAvatarIfMissing(
      existingIdentity.contactId,
      input.avatarUrl,
      existingIdentity.contact?.avatarUrl,
      input.logSource
    )
    return { contactId: existingIdentity.contactId }
  }

  const phoneIdentity = input.phone
    ? await findWhatsAppIdentityByPhone(input.workspaceId, input.phone)
    : null
  if (phoneIdentity?.contactId) {
    const identity = await createWhatsAppIdentityForContact({
      workspaceId: input.workspaceId,
      contactId: phoneIdentity.contactId,
      chatId: input.chatId,
    })
    await updateWhatsAppContactAvatarIfMissing(
      identity.contactId,
      input.avatarUrl,
      identity.contact?.avatarUrl ?? phoneIdentity.contact?.avatarUrl,
      input.logSource
    )
    return { contactId: identity.contactId }
  }

  const existingContact = await findContactByPhoneCandidates(
    input.workspaceId,
    phoneLookupCandidates(input.phone)
  )

  const contact = existingContact ?? (await createWhatsAppContact(input))

  const identity = await createWhatsAppIdentityForContact({
    workspaceId: input.workspaceId,
    contactId: contact.id,
    chatId: input.chatId,
    phone: input.phone ?? undefined,
  })

  await updateWhatsAppContactAvatarIfMissing(
    identity.contactId,
    input.avatarUrl,
    identity.contact?.avatarUrl ?? contact.avatarUrl,
    input.logSource
  )

  return { contactId: identity.contactId }
}

async function createWhatsAppMessageOnce(
  input: CreateWhatsAppMessageInput
): Promise<{ message: PersistedWhatsAppMessage; deduped: boolean }> {
  try {
    const message = await prisma.message.create({
      data: {
        workspaceId: input.workspaceId,
        conversationId: input.conversationId,
        direction: input.direction,
        externalMessageId: input.externalMessageId,
        text: input.text,
        mediaUrl: input.mediaUrl ?? null,
        mediaType: input.mediaType ?? null,
        status: MessageStatus.sent,
        createdAt: input.createdAt,
        callType: input.callType ?? undefined,
        callDurationSeconds: input.callDurationSeconds ?? undefined,
      },
      select: WHATSAPP_MESSAGE_SELECT,
    })
    return { message, deduped: false }
  } catch (error) {
    if (!(error instanceof Error) || !isDuplicatePrismaError(error)) throw error

    const message = await prisma.message.findUnique({
      where: {
        workspaceId_conversationId_externalMessageId: {
          workspaceId: input.workspaceId,
          conversationId: input.conversationId,
          externalMessageId: input.externalMessageId,
        },
      },
      select: WHATSAPP_MESSAGE_SELECT,
    })

    if (!message) {
      throw new Error("WhatsApp message duplicate could not be resolved")
    }

    return { message, deduped: true }
  }
}

export async function simulateIncomingWhatsAppWebMessage(
  input: SimulateIncomingWhatsAppWebMessageInput
): Promise<SimulateIncomingWhatsAppWebMessageResult> {
  const chatId = input.senderJid.trim()
  const phone = resolveWhatsAppPhone(chatId)
  const contactName = input.senderName?.trim() || phone || WHATSAPP_UNKNOWN_CONTACT_NAME
  const contactAvatarUrl = sanitizeExternalImageUrl(input.avatarUrl)

  const { contactId } = await ensureWhatsAppContact({
    workspaceId: input.workspaceId,
    chatId,
    phone,
    contactName,
    avatarUrl: contactAvatarUrl,
    logSource: "whatsapp-load-test",
  })

  const conversation = await prisma.conversation.upsert({
    where: {
      workspaceId_channelAccountId_externalChatId: {
        workspaceId: input.workspaceId,
        channelAccountId: input.channelAccountId,
        externalChatId: chatId,
      },
    },
    update: {
      contactId,
      channelAccountId: input.channelAccountId,
    },
    create: {
      workspaceId: input.workspaceId,
      channelAccountId: input.channelAccountId,
      externalChatId: chatId,
      contactId,
      lastMessageAt: input.messageAt,
      unreadCount: 0,
    },
  })

  const { message: savedMessage, deduped } = await createWhatsAppMessageOnce({
    workspaceId: input.workspaceId,
    conversationId: conversation.id,
    direction: Direction.in,
    externalMessageId: input.externalMessageId,
    text: input.text,
    createdAt: input.messageAt,
  })

  if (!deduped) {
    await prisma.conversation.update({
      where: { id: conversation.id },
      data: {
        unreadCount: { increment: 1 },
        contactId,
        archivedAt: null,
        deletedAt: null,
        ...startConversationSla(input.messageAt),
      },
    })
    await moveLastMessageAtForward({
      workspaceId: input.workspaceId,
      conversationId: conversation.id,
      messageAt: input.messageAt,
    })

    await ensureLeadForConversation({
      workspaceId: input.workspaceId,
      conversationId: conversation.id,
      contactId,
      provider: Provider.whatsapp,
      providerLabel: "WhatsApp",
    })

    await recordTimelineEvent({
      workspaceId: input.workspaceId,
      entityType: TimelineEntityType.conversation,
      entityId: conversation.id,
      type: "message.received.whatsapp",
      payload: {
        messageId: savedMessage.id,
        text: input.text,
        chatId,
        source: "whatsapp_web_load_test",
      },
    })

    await emitEvent({
      name: "message.received",
      workspaceId: input.workspaceId,
      entityType: TimelineEntityType.conversation,
      entityId: conversation.id,
      payload: {
        conversationId: conversation.id,
        messageId: savedMessage.id,
        channel: Provider.whatsapp,
        source: "whatsapp_web_load_test",
      },
    })

    broadcastToWorkspace(input.workspaceId, {
      type: "message.received",
      payload: {
        conversationId: conversation.id,
        messageId: savedMessage.id,
        message: {
          id: savedMessage.id,
          text: input.text,
          mediaType: null,
          mediaUrl: null,
          hasMedia: false,
          direction: Direction.in,
          createdAt: input.messageAt,
          callType: null,
          callDurationSeconds: null,
        },
      },
    })
    invalidateConversationsCache(input.workspaceId).catch(() => {})
  }

  return {
    conversationId: conversation.id,
    contactId,
    messageId: savedMessage.id,
    deduped,
  }
}

async function resolveWhatsAppContactAvatar(sock: WASocket, chatId: string): Promise<string | undefined> {
  const profilePictureUrlFn = (
    sock as WASocket & {
      profilePictureUrl?: (jid: string, type?: "preview" | "image") => Promise<string>
    }
  ).profilePictureUrl

  if (typeof profilePictureUrlFn !== "function") return undefined

  try {
    const raw = await profilePictureUrlFn(chatId, "image")
    return sanitizeExternalImageUrl(raw)
  } catch (error) {
    logger.debug({ err: error, chatId }, "[whatsapp] failed to resolve contact avatar")
    return undefined
  }
}

/** WhatsApp bergan rasm havolasi muddatli, shuning uchun rasm o'z omborimizga ko'chiriladi. */
async function refreshWhatsAppContactAvatar(
  sock: WASocket,
  input: { workspaceId: string; contactId: string; chatId: string }
): Promise<void> {
  const { workspaceId, contactId, chatId } = input
  try {
    const contact = await prisma.contact.findUnique({
      where: { id: contactId, workspaceId },
      select: { avatarUrl: true },
    })
    // Ko'chirilgan yoki CRM da qo'yilgan rasm o'zgartirilmaydi, faqat eski muddatli havola yangilanadi.
    if (!contact || (contact.avatarUrl && !contact.avatarUrl.includes(".whatsapp.net/"))) return

    const remoteUrl = await resolveWhatsAppContactAvatar(sock, chatId)
    if (!remoteUrl) return
    const stored = await uploadRemoteMediaToR2({
      workspaceId,
      provider: "whatsapp",
      remoteUrl,
      mediaTypeHint: "image/jpeg",
      sourceId: contactId,
      folder: "avatars",
    })
    await prisma.contact.updateMany({
      where: { id: contactId, workspaceId, avatarUrl: contact.avatarUrl },
      data: { avatarUrl: stored?.url ?? remoteUrl },
    })
  } catch (error) {
    logger.debug({ err: error, contactId }, "[whatsapp] failed to refresh contact avatar")
  }
}

function unwrapMessage(message: proto.IMessage | null | undefined): proto.IMessage | null {
  if (!message) return null

  const innerMessage = message as proto.IMessage & {
    ephemeralMessage?: { message?: proto.IMessage }
    viewOnceMessage?: { message?: proto.IMessage }
    viewOnceMessageV2?: { message?: proto.IMessage }
    viewOnceMessageV2Extension?: { message?: proto.IMessage }
    documentWithCaptionMessage?: { message?: proto.IMessage }
    associatedChildMessage?: { message?: proto.IMessage }
    lottieStickerMessage?: { message?: proto.IMessage }
  }
  const inner: proto.IMessage | undefined =
    innerMessage.ephemeralMessage?.message ||
    innerMessage.viewOnceMessage?.message ||
    innerMessage.viewOnceMessageV2?.message ||
    innerMessage.viewOnceMessageV2Extension?.message ||
    innerMessage.documentWithCaptionMessage?.message ||
    innerMessage.associatedChildMessage?.message ||
    innerMessage.lottieStickerMessage?.message

  if (inner) return unwrapMessage(inner)
  return message
}

/**
 * "append" upsert — Baileys offline (reconnect paytida yetkazilgan) xabarlarni shunday beradi.
 * Faqat oxirgi sinxronizatsiyadan keyingi xabarlarni olamiz;
 * dublikatlar unique kalit (workspaceId, conversationId, externalMessageId) bilan to'xtatiladi.
 * CRM shu socket'dan yuborgani ham "append" bo'lib keladi, shuning uchun o'zimiznikidan faqat
 * socket ochilishidan oldingisi olinadi: u CRM uzilgan paytda telefondan yozilgan javob.
 */
function isAppendCatchUpCandidate(msg: WAMessage, cutoff: Date, socketOpenedAt: Date): boolean {
  const timestampSec = Number(msg.messageTimestamp)
  if (!Number.isFinite(timestampSec) || timestampSec <= 0) return false
  if (msg.key.fromMe && timestampSec >= Math.floor(socketOpenedAt.getTime() / 1000)) return false
  return timestampSec * 1000 > cutoff.getTime()
}

/** Append (qayta yetkazish) uchun: allaqachon saqlangan xabar uchun media yuklash/upsert qilmaymiz. */
async function isWhatsAppMessageAlreadyStored(
  workspaceId: string,
  channelAccountId: string,
  chatIds: string[],
  externalMessageId: string
): Promise<boolean> {
  try {
    const conversation = await prisma.conversation.findUnique({
      where: {
        workspaceId_channelAccountId_externalChatId: {
          workspaceId,
          channelAccountId,
          externalChatId: await findConversationChatId(workspaceId, channelAccountId, chatIds),
        },
      },
      select: { id: true },
    })
    if (!conversation) return false

    const message = await prisma.message.findUnique({
      where: {
        workspaceId_conversationId_externalMessageId: {
          workspaceId,
          conversationId: conversation.id,
          externalMessageId,
        },
      },
      select: { id: true },
    })
    return Boolean(message)
  } catch (error) {
    logger.debug({ err: error, channelAccountId, externalMessageId }, "[whatsapp] append pre-dedupe check failed")
    return false
  }
}

function isOwnWhatsAppJid(sock: WASocket, jid: string): boolean {
  return [sock.user?.id, sock.user?.lid].some((own) => jidNormalizedUser(own) === jidNormalizedUser(jid))
}

/**
 * Mijozning ma'lum manzillari: WhatsApp uni goh telefon, goh LID bilan yuboradi, suhbat esa
 * bittasi bilan saqlangan (eski yozuvlarda ikkalasi bilan ham bo'lishi mumkin). Muqobil manzil
 * kelmasa, u Baileys saqlagan juftlikdan olinadi.
 */
async function getKnownChatIds(sock: WASocket, chatId: string, alternateJid?: string): Promise<string[]> {
  const alternate = jidNormalizedUser(alternateJid)
  // Telefondan yozilgan o'z xabarimizda muqobil manzil mijozniki emas, o'zimizniki bo'lishi mumkin.
  if (alternate && !isOwnWhatsAppJid(sock, alternate)) return [chatId, alternate]

  const phoneUser = getWhatsAppPhoneFromJid(chatId)?.slice(1)
  if (phoneUser) {
    // getLIDForPN topilmagan juftlikni WhatsApp serveridan so'raydi, shuning uchun saqlangani o'qiladi.
    const { [phoneUser]: lidUser } = await sock.authState.keys.get("lid-mapping", [phoneUser])
    return lidUser ? [chatId, `${lidUser}@lid`] : [chatId]
  }
  if (!isWhatsAppLidJid(chatId)) return [chatId]

  const phoneJid = await sock.signalRepository.lidMapping.getPNForLID(chatId).catch(() => null)
  return phoneJid ? [chatId, jidNormalizedUser(phoneJid)] : [chatId]
}

/** Mijozning mavjud suhbati qaysi manzil bilan saqlangan bo'lsa shu, suhbat yo'q bo'lsa birinchi manzil. */
async function findConversationChatId(
  workspaceId: string,
  channelAccountId: string,
  chatIds: string[]
): Promise<string> {
  if (chatIds.length === 1) return chatIds[0]

  const conversations: Array<{ externalChatId: string }> = await prisma.conversation.findMany({
    where: { workspaceId, channelAccountId, externalChatId: { in: chatIds } },
    select: { externalChatId: true },
  })
  return chatIds.find((id) => conversations.some((item) => item.externalChatId === id)) ?? chatIds[0]
}

/**
 * Baileys xabarini suhbatga yoziladigan ko'rinishga o'tkazadi; suhbatga yozilmaydiganlari uchun null.
 * Bu yerdagi baza so'rovlari xato bermaydi: saqlashdagi xato qayta uriniladi, bu yerdagisi esa yo'q.
 */
async function readWhatsAppWebMessage(
  sock: WASocket,
  msg: WAMessage,
  context: { workspaceId: string; channelAccountId: string; isAppend: boolean }
): Promise<WhatsAppWebMessageInput | null> {
  const { workspaceId, channelAccountId, isAppend } = context
  const messageStubType = typeof msg.messageStubType === "number" ? msg.messageStubType : null
  const isMissedCallStub = messageStubType !== null && MISSED_CALL_STUB_TYPES.has(messageStubType)
  if (!msg.message && !isMissedCallStub) return null

  const myJid = sock.user?.id
  let chatId = msg.key.remoteJid
  // Baileys v7: LID chatlarda telefon raqamli JID shu yerda bo'lishi mumkin (va aksincha).
  let alternateJid = msg.key.remoteJidAlt
  const participantJid = msg.key.participant

  if (!chatId) return null

  if (myJid && chatId === myJid && participantJid) {
    chatId = participantJid
    alternateJid = msg.key.participantAlt
  }

  if (chatId.endsWith("@g.us") || chatId.endsWith("@broadcast") || chatId.endsWith("@newsletter")) return null
  // Xodimning "o'ziga yozilgan" xabarlari mijoz suhbati emas.
  if (isOwnWhatsAppJid(sock, chatId)) return null

  const isOutgoing = Boolean(msg.key.fromMe)
  let text = ""
  let media: IncomingWhatsAppMedia | null = null
  let callType: InboxCallType | null = null
  let callDurationSeconds: number | null = null

  if (isMissedCallStub) {
    const isVideoCall =
      messageStubType === proto.WebMessageInfo.StubType.CALL_MISSED_VIDEO ||
      messageStubType === proto.WebMessageInfo.StubType.CALL_MISSED_GROUP_VIDEO
    callType = isOutgoing ? "canceled" : "missed"
    text = buildCallText(callType, isVideoCall)
  } else {
    const normalized = unwrapMessage(msg.message)
    if (!normalized) return null

    media = readWhatsAppMedia(normalized)
    if (normalized.conversation) {
      text = normalized.conversation
    } else if (normalized.extendedTextMessage) {
      text = normalized.extendedTextMessage.text || ""
    } else if (media) {
      text = media.text
    } else if (normalized.call) {
      const rawCall = normalized.call as {
        duration?: number | null
        durationSeconds?: number | null
        isVideo?: boolean
        video?: boolean
      }
      callType = isOutgoing ? "outgoing" : "incoming"
      const duration = Number(rawCall.durationSeconds ?? rawCall.duration)
      callDurationSeconds = Number.isFinite(duration) && duration > 0 ? Math.floor(duration) : null
      text = buildCallText(callType, Boolean(rawCall.isVideo || rawCall.video))
    } else {
      text = describeWhatsAppWebMessage(normalized)
    }
  }

  if (!text.trim()) return null

  const chatIds = await getKnownChatIds(sock, chatId, alternateJid)
  const messageAt = parseWhatsAppTimestamp(msg.messageTimestamp)
  const externalMessageId = msg.key.id || `${chatId}-${messageAt.getTime()}`

  if (isAppend && (await isWhatsAppMessageAlreadyStored(workspaceId, channelAccountId, chatIds, externalMessageId))) {
    return null
  }

  const downloaded = media
    ? await downloadIncomingWhatsAppMedia(sock, msg, media, { workspaceId, channelAccountId, externalMessageId })
    : null

  return {
    workspaceId,
    channelAccountId,
    chatIds,
    isOutgoing,
    externalMessageId,
    messageAt: messageAt.toISOString(),
    pushName: msg.pushName ?? null,
    text,
    mediaUrl: downloaded?.mediaUrl ?? null,
    mediaType: downloaded?.mediaType ?? null,
    callType,
    callDurationSeconds,
  }
}

/** Xabarni suhbatga yozadi. Xato bo'lsa qayta chaqirish xavfsiz: yozilgan xabar ikkinchi marta yozilmaydi. */
export async function saveWhatsAppWebMessage(
  input: WhatsAppWebMessageInput
): Promise<{ contactId: string; deduped: boolean }> {
  const { workspaceId, channelAccountId, chatIds, isOutgoing, externalMessageId } = input
  const chatId = chatIds[0]
  const messageAt = new Date(input.messageAt)
  // Telefon faqat `@s.whatsapp.net` JID dan; `@lid` raqami telefon emas.
  const phone = resolveWhatsAppPhone(...chatIds)
  const conversationChatId = await findConversationChatId(workspaceId, channelAccountId, chatIds)

  const resolved = await ensureWhatsAppContact({
    workspaceId,
    chatId,
    phone,
    // Telefondan yozilgan xabarda pushName mijozniki emas, xodimniki.
    contactName: (!isOutgoing && input.pushName) || phone || WHATSAPP_UNKNOWN_CONTACT_NAME,
    logSource: "whatsapp",
  })
  // Chatning ikkinchi manzili (LID yoki telefon) avvalgi kontaktda qolgan bo'lishi mumkin.
  const linkedContactId = await findLinkedContactId({
    workspaceId,
    channelAccountId,
    externalChatId: conversationChatId,
  })
  const contactId =
    linkedContactId ??
    (await restoreContactOnInbound({
      workspaceId,
      contactId: resolved.contactId,
      provider: Provider.whatsapp,
    }))

  const conversation = await prisma.conversation.upsert({
    where: {
      workspaceId_channelAccountId_externalChatId: {
        workspaceId,
        channelAccountId,
        externalChatId: conversationChatId,
      },
    },
    update: { contactId },
    create: {
      workspaceId,
      channelAccountId,
      externalChatId: conversationChatId,
      contactId,
      lastMessageAt: messageAt,
      unreadCount: 0,
    },
    select: { id: true },
  })

  // Suhbat hisoblagichlari xabar bilan birga yoziladi: qayta urinish yozilgan xabarda to'xtaydi.
  let savedMessage: PersistedWhatsAppMessage
  try {
    const [created] = await prisma.$transaction([
      prisma.message.create({
        data: {
          workspaceId,
          conversationId: conversation.id,
          direction: isOutgoing ? Direction.out : Direction.in,
          externalMessageId,
          text: input.text,
          mediaUrl: input.mediaUrl,
          mediaType: input.mediaType,
          status: MessageStatus.sent,
          createdAt: messageAt,
          callType: input.callType,
          callDurationSeconds: input.callDurationSeconds,
        },
        select: WHATSAPP_MESSAGE_SELECT,
      }),
      prisma.conversation.update({
        where: { id: conversation.id },
        data: {
          // Arxivlangan/o'chirilgan suhbat yangi xabar bilan Inbox'ga qaytadi.
          archivedAt: null,
          deletedAt: null,
          ...(isOutgoing ? {} : { unreadCount: { increment: 1 }, ...startConversationSla(messageAt) }),
        },
        select: { id: true },
      }),
      moveLastMessageAtForward({ workspaceId, conversationId: conversation.id, messageAt }),
    ])
    savedMessage = created
  } catch (error) {
    if (!(error instanceof Error) || !isDuplicatePrismaError(error)) throw error
    logger.debug(
      { workspaceId, channelAccountId, conversationId: conversation.id, externalMessageId },
      "[whatsapp] duplicate message ignored"
    )
    return { contactId, deduped: true }
  }

  if (isOutgoing) {
    // Kechikib yozilgan javobdan keyin mijoz yana yozgan bo'lsa, o'sha xabar hali o'qilmagan.
    const newerIncoming = await prisma.message.findFirst({
      where: {
        workspaceId,
        conversationId: conversation.id,
        direction: Direction.in,
        deletedAt: null,
        createdAt: { gt: messageAt },
      },
      select: { id: true },
    })
    if (!newerIncoming) {
      await resetConversationUnreadCountByConversationId({
        workspaceId,
        conversationId: conversation.id,
        source: "whatsapp_outgoing_activity",
      })
    }
    await stopConversationSla({ workspaceId, id: conversation.id }, messageAt)
  } else {
    // Centralized rejimda yangi suhbat uchun UNASSIGNED Lead yaratamiz
    await ensureLeadForConversation({
      workspaceId,
      conversationId: conversation.id,
      contactId,
      provider: Provider.whatsapp,
      providerLabel: "WhatsApp",
    })

    await recordTimelineEvent({
      workspaceId,
      entityType: TimelineEntityType.conversation,
      entityId: conversation.id,
      type: "message.received.whatsapp",
      payload: {
        messageId: savedMessage.id,
        text: savedMessage.text,
        mediaUrl: savedMessage.mediaUrl,
        mediaType: savedMessage.mediaType,
        callType: savedMessage.callType,
        callDurationSeconds: savedMessage.callDurationSeconds,
        chatId,
      },
    })

    await emitEvent({
      name: "message.received",
      workspaceId,
      entityType: TimelineEntityType.conversation,
      entityId: conversation.id,
      payload: {
        conversationId: conversation.id,
        messageId: savedMessage.id,
        channel: Provider.whatsapp,
      },
    })
  }

  broadcastToWorkspace(workspaceId, {
    type: "message.received",
    payload: {
      conversationId: conversation.id,
      messageId: savedMessage.id,
      message: {
        id: savedMessage.id,
        text: savedMessage.text,
        mediaType: savedMessage.mediaType,
        mediaUrl: savedMessage.mediaUrl,
        hasMedia: Boolean(savedMessage.mediaUrl),
        direction: savedMessage.direction,
        createdAt: savedMessage.createdAt,
        callType: savedMessage.callType,
        callDurationSeconds: savedMessage.callDurationSeconds,
      },
    },
  })
  invalidateConversationsCache(workspaceId).catch(() => {})
  return { contactId, deduped: false }
}

const REJECTED_MESSAGE_RECHECK_MS = 5_000

/** WhatsApp yuborilgan xabarni qabul qilmadi: suhbatda "Yuborilmadi" ko'rinadi. */
async function markOutboundMessageRejected(
  workspaceId: string,
  channelAccountId: string,
  externalMessageId: string
): Promise<void> {
  const findMessage = () =>
    prisma.message.findFirst({
      where: { workspaceId, externalMessageId, direction: Direction.out, conversation: { channelAccountId } },
      select: { id: true, conversationId: true },
    })

  let message = await findMessage()
  if (!message) {
    // Rad javobi xabar id si bazaga yozilishidan oldin kelishi mumkin.
    await new Promise((resolve) => setTimeout(resolve, REJECTED_MESSAGE_RECHECK_MS))
    message = await findMessage()
  }
  if (!message) return

  const { count } = await prisma.message.updateMany({
    where: { id: message.id, status: { in: [MessageStatus.pending, MessageStatus.sent] } },
    data: { status: MessageStatus.failed },
  })
  if (count === 0) return

  broadcastToWorkspace(workspaceId, {
    type: "message.sent",
    payload: { conversationId: message.conversationId, messageId: message.id, status: MessageStatus.failed },
  })
}

type MessageHandlerOptions = {
  generation: number
  /** "append" xabarlar uchun pastki chegara: oldingi lastSyncAt yoki 24 soat oldin. */
  appendCutoff: Date
}

function setupMessageHandler(
  sock: WASocket,
  channelAccountId: string,
  workspaceId: string,
  options: MessageHandlerOptions
): void {
  const socketOpenedAt = new Date()
  const avatarCheckedContactIds = new Set<string>()

  const saveOrQueue = async (input: WhatsAppWebMessageInput): Promise<void> => {
    let saved: Awaited<ReturnType<typeof saveWhatsAppWebMessage>>
    try {
      saved = await saveWhatsAppWebMessage(input)
    } catch (error) {
      logger.error(
        { err: error, channelAccountId, workspaceId, externalMessageId: input.externalMessageId },
        "[whatsapp] failed to save message; queued for retry"
      )
      // WhatsApp yetkazilgan xabarni qayta yubormaydi, shuning uchun u navbatda saqlanadi.
      await incomingRetryQueue.add("message", input, {
        delay: INCOMING_RETRY_DELAY_MS,
        maxAttempts: INCOMING_RETRY_MAX_ATTEMPTS,
      })
      return
    }

    if (saved.deduped || avatarCheckedContactIds.has(saved.contactId)) return
    avatarCheckedContactIds.add(saved.contactId)
    void refreshWhatsAppContactAvatar(sock, { workspaceId, contactId: saved.contactId, chatId: input.chatIds[0] })
  }

  sock.ev.on("chats.update", async (updates: ChatUpdate[]) => {
    for (const update of updates) {
      try {
        if (typeof update.id !== "string") continue
        // -1 — telefonda "o'qilmagan" deb belgilandi; faqat 0 o'qilganini bildiradi.
        if (update.unreadCount !== 0) continue

        for (const externalChatId of await getKnownChatIds(sock, jidNormalizedUser(update.id))) {
          await resetConversationUnreadCount({
            workspaceId,
            channelAccountId,
            externalChatIds: [externalChatId],
            source: "whatsapp_chat_update",
          })
        }
      } catch (error) {
        logger.error({ err: error, update, channelAccountId, workspaceId }, "[whatsapp] failed to apply chat read sync")
      }
    }
  })

  // Shaxsiy chat kvitansiyalari shu yerda keladi; "message-receipt.update" faqat guruhlar uchun.
  sock.ev.on("messages.update", async (updates: WAMessageUpdate[]) => {
    for (const { key, update } of updates) {
      try {
        if (!key.fromMe || !key.id || !key.remoteJid) continue

        if (update.status === proto.WebMessageInfo.Status.ERROR) {
          await markOutboundMessageRejected(workspaceId, channelAccountId, key.id)
        } else if (
          update.status === proto.WebMessageInfo.Status.READ ||
          update.status === proto.WebMessageInfo.Status.PLAYED
        ) {
          for (const externalChatId of await getKnownChatIds(sock, jidNormalizedUser(key.remoteJid))) {
            await markOutboundMessagesRead({
              workspaceId,
              channelAccountId,
              externalChatIds: [externalChatId],
              externalMessageIds: [key.id],
              source: "whatsapp_message_receipt",
            })
          }
        }
      } catch (error) {
        logger.error({ err: error, key, channelAccountId, workspaceId }, "[whatsapp] failed to apply message status")
      }
    }
  })

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify" && type !== "append") return
    if (isStaleGeneration(channelAccountId, options.generation)) return

    const isAppend = type === "append"
    const batch = isAppend
      ? messages.filter((msg) => isAppendCatchUpCandidate(msg, options.appendCutoff, socketOpenedAt))
      : messages
    if (batch.length === 0) return

    try {
      if (await isChannelAccountDisconnected(channelAccountId)) {
        logger.warn(
          { channelAccountId, workspaceId, type, count: batch.length },
          "[whatsapp] inbound ignored: channel account is disconnected; stopping local socket"
        )
        await stopWhatsAppClientLocally(channelAccountId, { releaseLease: true, authMode: "close" })
        return
      }
    } catch (error) {
      logger.error({ err: error, channelAccountId }, "[whatsapp] inbound account guard failed")
      return
    }

    for (const msg of batch) {
      try {
        const input = await readWhatsAppWebMessage(sock, msg, { workspaceId, channelAccountId, isAppend })
        if (!input) continue

        await saveOrQueue(input)
        logger.info({
            channelAccountId,
            workspaceId,
            chatId: input.chatIds[0],
            upsertType: type,
            messageId: msg.key.id,
          }, "[whatsapp] message processed")
      } catch (error) {
        logger.error({ err: error, channelAccountId, messageId: msg.key.id }, "[whatsapp] error processing message")
      }
    }
  })

  /**
   * Mijoz go'shakni o'zi qo'ygan yoki xodim rad etgan qo'ng'iroq. Baileys xabarni faqat vaqt tugagan
   * qo'ng'iroq uchun yaratadi (id si bir xil, shuning uchun takrorlanmaydi), qolgani uchun hodisa beradi.
   */
  const ringingCallIds = new Set<string>()
  const callEndReasons = new Map<string, string>()

  // Tugash sababi Baileys hodisasida yo'q, usiz telefonda olingan qo'ng'iroq ham "o'tkazib yuborilgan" ko'rinadi.
  sock.ws.on("CB:call", ({ content }: BinaryNode) => {
    const end = Array.isArray(content) ? content.find(({ tag }) => tag === "terminate") : undefined
    const callId = end?.attrs["call-id"]
    if (callId && end?.attrs.reason) callEndReasons.set(callId, end.attrs.reason)
  })

  sock.ev.on("call", async (calls: WACallEvent[]) => {
    for (const call of calls) {
      try {
        if (call.status === "offer") {
          if (!call.isGroup) ringingCallIds.add(call.id)
          continue
        }
        // Qolgan holatlar (ringing, preaccept, transport, relaylatency) qo'ng'iroq hali tugamaganini bildiradi.
        if (!["accept", "reject", "timeout", "terminate"].includes(call.status)) continue

        const endReason = callEndReasons.get(call.id)
        callEndReasons.delete(call.id)
        if (!ringingCallIds.delete(call.id)) continue
        if (call.status === "accept" || call.status === "timeout" || endReason === "accepted_elsewhere") continue

        const chatId = jidNormalizedUser(call.chatId)
        if (isOwnWhatsAppJid(sock, chatId) || isStaleGeneration(channelAccountId, options.generation)) continue
        if (await isChannelAccountDisconnected(channelAccountId)) continue

        const callType = call.status === "reject" || endReason === "rejected_elsewhere" ? "declined" : "missed"
        await saveOrQueue({
          workspaceId,
          channelAccountId,
          chatIds: await getKnownChatIds(sock, chatId),
          isOutgoing: false,
          externalMessageId: call.id,
          messageAt: call.date.toISOString(),
          pushName: null,
          text: buildCallText(callType, Boolean(call.isVideo)),
          mediaUrl: null,
          mediaType: null,
          callType,
          callDurationSeconds: null,
        })
      } catch (error) {
        logger.error({ err: error, channelAccountId, callId: call.id }, "[whatsapp] error processing call")
      }
    }
  })
}

export async function getConnectedClient(channelAccountId: string): Promise<WASocket | null> {
  if (activeClients.has(channelAccountId)) {
    return activeClients.get(channelAccountId)!
  }
  return null
}

export async function waitForWhatsAppClientConnected(
  channelAccountId: string,
  timeoutMs: number = 20000
): Promise<WASocket | null> {
  const startedAt = Date.now()

  while (Date.now() - startedAt < timeoutMs) {
    const client = activeClients.get(channelAccountId)
    if (client) return client
    await new Promise((resolve) => setTimeout(resolve, 250))
  }

  return null
}

export async function sendWhatsAppMessage(
  channelAccountId: string,
  chatId: string,
  text: string,
  media?: {
    url: string
    mediaType: string
    fileName?: string
  }
): Promise<WhatsAppSendResult | null> {
  const client = await getConnectedClient(channelAccountId)
  if (!client) {
    throw new Error("WhatsApp client not connected")
  }

  // Baileys `{ url }` http(s) bo'lmasa uni LOKAL FAYL yo'li deb o'qiydi — bunga yo'l qo'ymaymiz.
  if (media && !sanitizeExternalImageUrl(media.url)) {
    throw new Error("WhatsApp media url must be an absolute http(s) URL")
  }

  const result = media
    ? await client.sendMessage(
        chatId,
        media.mediaType.startsWith("image/")
          ? { image: { url: media.url }, caption: text || undefined }
          : media.mediaType.startsWith("video/")
            ? { video: { url: media.url }, caption: text || undefined }
            : media.mediaType.startsWith("audio/")
              ? { audio: { url: media.url }, mimetype: media.mediaType }
              : {
                  document: { url: media.url },
                  fileName: media.fileName || "attachment",
                  mimetype: media.mediaType,
                  caption: text || undefined,
                }
      )
    : await client.sendMessage(chatId, { text })
  if (!result?.key?.id) return null

  if (media?.mediaType.startsWith("audio/") && text.trim()) {
    // Audioda izoh bo'lmaydi: matn alohida ketadi. Xatosi yutiladi, aks holda qayta urinish audioni takrorlaydi.
    await client.sendMessage(chatId, { text }).catch((error: unknown) => {
      logger.warn({ err: error, channelAccountId, chatId }, "[whatsapp] failed to send the text of an audio message")
    })
  }
  return { key: { id: result.key.id } }
}

/**
 * Ataylab uzish (soft disconnect / qayta QR): socketni yopadi, kutilayotgan reconnect timerini
 * bekor qiladi (yangisini rejalashtirmaydi), auth yozuvlarini to'xtatadi va lease ni bo'shatadi.
 * `logout` — saqlangan sessiya kerak bo'lmaganda: qurilma telefondagi ro'yxatdan ham chiqariladi.
 * DB statuslariga tegmaydi — ularni chaqiruvchi (route) boshqaradi.
 */
export async function disconnectClient(channelAccountId: string, options?: { logout?: boolean }): Promise<void> {
  await stopWhatsAppClientLocally(channelAccountId, {
    releaseLease: true,
    authMode: "close",
    logout: options?.logout,
  })
}

/**
 * Graceful shutdown: barcha socketlarni logout QILMASDAN yopadi (creds va DB statuslari saqlanadi,
 * keyingi boot ularni tiklaydi), reconnect timerlarini tozalaydi, auth yozuvlarini kutadi va
 * lease larni bo'shatadi. Shundan keyin yangi socket ishga tushirilmaydi.
 */
export async function shutdownAllWhatsAppClients(): Promise<void> {
  acceptingNewClients = false

  const channelAccountIds = new Set<string>([
    ...activeClients.keys(),
    ...pendingClients.keys(),
    ...startingClients.keys(),
    ...reconnectTimers.keys(),
    ...leaseRenewalTimers.keys(),
    ...authStateHandles.keys(),
  ])

  await Promise.allSettled(
    [...channelAccountIds].map((channelAccountId) =>
      stopWhatsAppClientLocally(channelAccountId, { releaseLease: true, authMode: "flush" })
    )
  )

  logger.info({ count: channelAccountIds.size }, "[whatsapp] all clients stopped for shutdown")
}

export function getWhatsAppClientStats(): {
  connected: number
  connecting: number
  reconnectScheduled: number
} {
  return {
    connected: activeClients.size,
    connecting: pendingClients.size + startingClients.size,
    reconnectScheduled: reconnectTimers.size,
  }
}

async function markWhatsAppQrExpired(channelAccountId: string): Promise<void> {
  await Promise.allSettled([
    prisma.whatsAppSession.update({
      where: { channelAccountId },
      data: { status: "disconnected", qrCode: null },
    }),
    prisma.channelAccount.update({
      where: { id: channelAccountId },
      data: { status: DISCONNECTED_ACCOUNT_STATUS },
    }),
  ])
  accountStatusCache.delete(channelAccountId)
}

export async function initializeAllWhatsAppClients(): Promise<void> {
  const sessions = await prisma.whatsAppSession.findMany({
    where: {
      // close handler "reconnecting" qo'yadi — restart paytida ular ham tiklanishi kerak.
      status: { in: RESTORABLE_SESSION_STATUSES },
      // Foydalanuvchi uzgan akkauntlar hech qachon tiklanmaydi.
      channelAccount: { is: { status: { not: DISCONNECTED_ACCOUNT_STATUS } } },
    },
    select: {
      channelAccountId: true,
      workspaceId: true,
      status: true,
      authState: true,
    },
  })

  for (const session of sessions) {
    const authInspection = inspectWhatsAppAuthState(session.authState)
    if (authInspection === "empty" || authInspection === "unregistered") {
      // Ro'yxatdan o'tgan creds yo'q: boot da QR sessiya ochishdan foyda yo'q.
      logger.warn(
        { channelAccountId: session.channelAccountId, status: session.status, authInspection },
        "[whatsapp] skipping restore: session has no registered credentials"
      )
      // Eski jarayon ko'rsatgan QR endi ishlamaydi: ekranda qolib ketmasin.
      await markWhatsAppQrExpired(session.channelAccountId)
      continue
    }
    // "corrupt" ataylab davom etadi: getPrismaAuthState baland ovozda yiqiladi va akkauntni
    // qayta ulash uchun belgilaydi (authState ustidan yozilmaydi).

    try {
      await ensureWhatsAppClient(session.channelAccountId, session.workspaceId, {
        onConnected: () => logger.info({ channelAccountId: session.channelAccountId }, "[whatsapp] reconnected"),
        onDisconnected: () => logger.info({ channelAccountId: session.channelAccountId }, "[whatsapp] disconnected"),
        retryWhenLeaseHeld: true,
      })
    } catch (error) {
      logger.error({ err: error, channelAccountId: session.channelAccountId }, "[whatsapp] failed to initialize")
    }
  }
}

export { activeClients }
