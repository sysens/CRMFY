import {
  Browsers,
  DisconnectReason,
  WASocket,
  fetchLatestWaWebVersion,
  proto,
  downloadMediaMessage,
} from "@whiskeysockets/baileys"
import type { WAMessage, ChatUpdate, MessageUserReceiptUpdate, ConnectionState } from "@whiskeysockets/baileys"
import makeWASocket from "@whiskeysockets/baileys"
import { Boom } from "@hapi/boom"
import { PrismaClientKnownRequestError } from "@prisma/client/runtime/library"
import { prisma } from "./db"
import type { TransactionClient } from "./db/transaction-client"
import { Direction, MessageStatus, Provider, TimelineEntityType } from "@/lib/shared/prisma-enums"
import { emitEvent, recordTimelineEvent } from "./events"
import { ensureLeadSource } from "./lead-sources"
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
import { uploadMediaBufferToR2 } from "./media-storage"
import {
  markOutboundMessagesRead,
  resetConversationUnreadCount,
  resetConversationUnreadCountByConversationId,
} from "./inbox/read-state"
import {
  describeWhatsAppDisconnectReason,
  isTerminalWhatsAppDisconnect,
  isTransientWhatsAppMediaAckStreamError,
  parseWhatsAppDisconnectErrorData,
} from "./whatsapp/disconnect-policy"
import { resolveWhatsAppPhone } from "./whatsapp/jid"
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
const WHATSAPP_RECONNECT_MAX_ATTEMPTS = readPositiveIntegerEnv("WHATSAPP_RECONNECT_MAX_ATTEMPTS", 10)
/** lastSyncAt bo'lmasa, reconnect da kelgan ("append") xabarlar uchun orqaga qarash oynasi. */
const WHATSAPP_APPEND_FALLBACK_WINDOW_MS = 24 * 60 * 60 * 1000
const WHATSAPP_ACCOUNT_STATUS_CACHE_TTL_MS = 10_000
/** Foydalanuvchi uzgan (soft disconnect) akkaunt: hech qachon boot/reconnect/inbound qilinmaydi. */
const DISCONNECTED_ACCOUNT_STATUS = "disconnected"
/** Reconnect urinishlari tugaganda — UI va monitoring "xato" deb ko'rsatadi. */
const RECONNECT_EXHAUSTED_STATUS = "error"
const RESTORABLE_SESSION_STATUSES = ["connected", "reconnecting"]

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
  status: string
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
      await Promise.allSettled([
        prisma.whatsAppSession.update({
          where: { channelAccountId },
          data: { status: "disconnected", qrCode: null },
        }),
        prisma.channelAccount.update({
          where: { id: channelAccountId },
          data: { status: "disconnected" },
        }),
      ])
      accountStatusCache.delete(channelAccountId)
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
        lastSyncAt: new Date(),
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
    if (nextAttempt > WHATSAPP_RECONNECT_MAX_ATTEMPTS) {
      handleWhatsAppReconnectExhausted(channelAccountId, workspaceId, nextAttempt - 1).catch((error: unknown) => {
        logger.error({ err: error, channelAccountId }, "[whatsapp] failed to finalize exhausted reconnect")
      })
      return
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

async function handleWhatsAppReconnectExhausted(
  channelAccountId: string,
  workspaceId: string,
  attempts: number
): Promise<void> {
  clearWhatsAppReconnect(channelAccountId)
  await releaseLeaseLocally(channelAccountId)
  logger.error(
    { channelAccountId, attempts },
    "[whatsapp] reconnect attempts exhausted; stopped until the user reconnects the account"
  )
  // authState saqlanadi — faqat status o'zgaradi.
  await writeLiveWhatsAppStatus(
    channelAccountId,
    { status: RECONNECT_EXHAUSTED_STATUS, qrCode: null },
    { status: RECONNECT_EXHAUSTED_STATUS }
  )
  void notifyIntegrationActivity({
    event: "session_expired",
    provider: "whatsapp",
    channelAccountId,
    workspaceId,
    status: RECONNECT_EXHAUSTED_STATUS,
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

type StopWhatsAppClientOptions = {
  releaseLease: boolean
  /** "close": navbatdagi auth yozuvlarini tugatib, keyingilarini o'chiradi; "flush": faqat kutadi. */
  authMode: "close" | "flush"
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
  for (const client of sockets) {
    endSocketWithoutLogout(client, channelAccountId)
  }

  const auth = authStateHandles.get(channelAccountId)
  authStateHandles.delete(channelAccountId)
  if (auth) {
    try {
      await (options.authMode === "close" ? auth.close() : auth.flush())
    } catch (error) {
      logger.warn({ err: error, channelAccountId }, "[whatsapp] failed to flush auth state while stopping client")
    }
  }

  stopLeaseRenewal(channelAccountId)
  if (options.releaseLease) {
    await releaseWhatsAppSocketLease(channelAccountId)
  }
}

interface ButtonsResponseMessage {
  buttonsResponseMessage?: {
    selectedButtonId?: string
  }
  listResponseMessage?: {
    singleSelectReply?: {
      selectedRowId?: string
    }
  }
}

type InboxCallType = "outgoing" | "incoming" | "missed" | "declined" | "canceled"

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

async function downloadIncomingWhatsAppMedia(
  msg: WAMessage,
  mimeTypeHint: string | null | undefined,
  mediaKind: string,
  context: {
    workspaceId: string
    channelAccountId: string
    externalMessageId: string
    fileName?: string | null
  }
): Promise<{ mediaUrl: string; mediaType: string } | null> {
  try {
    const downloaded = (await downloadMediaMessage(msg, "buffer", {})) as Buffer | Uint8Array | null
    if (!downloaded) return null
    const buffer = Buffer.isBuffer(downloaded) ? downloaded : Buffer.from(downloaded)
    const mimeCandidate = typeof mimeTypeHint === "string" ? mimeTypeHint.trim() : ""
    const mediaType =
      mimeCandidate && mimeCandidate.includes("/")
        ? mimeCandidate.split(";")[0]!.trim().toLowerCase()
        : "application/octet-stream"
    const uploaded = await uploadMediaBufferToR2({
      workspaceId: context.workspaceId,
      provider: "whatsapp",
      buffer,
      mediaType,
      sourceId: context.externalMessageId,
      fileName: context.fileName,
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
        mediaKind,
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
      phone,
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
        phone: input.phone,
      },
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
        phone: input.phone,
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

  const existingContact = input.phone
    ? await tx.contact.findFirst({
        where: {
          workspaceId: input.workspaceId,
          phone: input.phone,
        },
        select: {
          id: true,
          avatarUrl: true,
        },
      })
    : null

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

  return { contactId: contact.id, existingAvatarUrl: contact.avatarUrl }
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

  const existingContact = input.phone
    ? await prisma.contact.findFirst({
        where: {
          workspaceId: input.workspaceId,
          phone: input.phone,
        },
        select: {
          id: true,
          avatarUrl: true,
        },
      })
    : null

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
      lastMessageAt: input.messageAt,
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
        lastMessageAt: input.messageAt,
        contactId,
      },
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

function unwrapMessage(message: proto.IMessage | null | undefined): proto.IMessage | null {
  if (!message) return null

  const innerMessage = message as proto.IMessage & {
    ephemeralMessage?: { message?: proto.IMessage }
    viewOnceMessage?: { message?: proto.IMessage }
    viewOnceMessageV2?: { message?: proto.IMessage }
    viewOnceMessageV2Extension?: { message?: proto.IMessage }
    documentWithCaptionMessage?: { message?: proto.IMessage }
  }
  const inner: proto.IMessage | undefined =
    innerMessage.ephemeralMessage?.message ||
    innerMessage.viewOnceMessage?.message ||
    innerMessage.viewOnceMessageV2?.message ||
    innerMessage.viewOnceMessageV2Extension?.message ||
    innerMessage.documentWithCaptionMessage?.message

  if (inner) return unwrapMessage(inner)
  return message
}

/**
 * "append" upsert — Baileys offline (reconnect paytida yetkazilgan) xabarlarni shunday beradi.
 * Faqat kiruvchi (fromMe emas) va oxirgi sinxronizatsiyadan keyingi xabarlarni olamiz;
 * dublikatlar unique kalit (workspaceId, conversationId, externalMessageId) bilan to'xtatiladi.
 */
function isAppendCatchUpCandidate(msg: WAMessage, cutoff: Date): boolean {
  if (msg.key.fromMe) return false
  const timestampSec = Number(msg.messageTimestamp)
  if (!Number.isFinite(timestampSec) || timestampSec <= 0) return false
  return timestampSec * 1000 > cutoff.getTime()
}

/** Append (qayta yetkazish) uchun: allaqachon saqlangan xabar uchun media yuklash/upsert qilmaymiz. */
async function isWhatsAppMessageAlreadyStored(
  workspaceId: string,
  channelAccountId: string,
  chatId: string,
  externalMessageId: string
): Promise<boolean> {
  try {
    const conversation = await prisma.conversation.findUnique({
      where: {
        workspaceId_channelAccountId_externalChatId: {
          workspaceId,
          channelAccountId,
          externalChatId: chatId,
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
  sock.ev.on("chats.update", async (updates: ChatUpdate[]) => {
    for (const update of updates) {
      try {
        if (typeof update.id !== "string") continue
        if (typeof update.unreadCount !== "number" || update.unreadCount > 0) continue

        await resetConversationUnreadCount({
          workspaceId,
          channelAccountId,
          externalChatIds: [update.id],
          source: "whatsapp_chat_update",
        })
      } catch (error) {
        logger.error({ err: error, update, channelAccountId, workspaceId }, "[whatsapp] failed to apply chat read sync")
      }
    }
  })

  sock.ev.on("message-receipt.update", async (updates: MessageUserReceiptUpdate[]) => {
    for (const update of updates) {
      try {
        const messageId = update.key.id
        const remoteJid = update.key.remoteJid
        const hasReadTimestamp = update.receipt.readTimestamp != null || update.receipt.playedTimestamp != null

        if (!messageId || !remoteJid || !hasReadTimestamp) {
          continue
        }

        await markOutboundMessagesRead({
          workspaceId,
          channelAccountId,
          externalChatIds: [remoteJid],
          externalMessageIds: [messageId],
          source: "whatsapp_message_receipt",
        })
      } catch (error) {
        logger.error({ err: error, update, channelAccountId, workspaceId }, "[whatsapp] failed to apply message receipt sync")
      }
    }
  })

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify" && type !== "append") return
    if (isStaleGeneration(channelAccountId, options.generation)) return

    const isAppend = type === "append"
    const batch = isAppend
      ? messages.filter((msg) => isAppendCatchUpCandidate(msg, options.appendCutoff))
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
        const messageStubType = typeof msg.messageStubType === "number" ? msg.messageStubType : null
        const isMissedCallStub = messageStubType !== null && MISSED_CALL_STUB_TYPES.has(messageStubType)
        if (!msg.message && !isMissedCallStub) continue

        const myJid = sock.user?.id
        let chatId = msg.key.remoteJid
        // Baileys v7: LID chatlarda telefon raqamli JID shu yerda bo'lishi mumkin (va aksincha).
        let alternateJid = msg.key.remoteJidAlt
        const participantJid = msg.key.participant

        if (!chatId) continue

        if (myJid && chatId === myJid && participantJid) {
          chatId = participantJid
          alternateJid = msg.key.participantAlt
        }

        if (!chatId) continue
        if (chatId.endsWith("@g.us") || chatId.endsWith("@broadcast") || chatId.endsWith("@newsletter")) continue
        if (myJid && chatId === myJid) continue

        // Telefon faqat `@s.whatsapp.net` JID dan; `@lid` raqami telefon emas.
        const phone = resolveWhatsAppPhone(chatId, alternateJid)
        const messageAt = parseWhatsAppTimestamp(msg.messageTimestamp)
        const isOutgoingMessage = Boolean(msg.key.fromMe)
        const externalMessageId = msg.key.id || `${chatId}-${messageAt.getTime()}`

        if (
          isAppend &&
          (await isWhatsAppMessageAlreadyStored(workspaceId, channelAccountId, chatId, externalMessageId))
        ) {
          continue
        }

        let text = ""
        let mediaUrl: string | null = null
        let mediaType: string | null = null
        let callType: InboxCallType | null = null
        let callDurationSeconds: number | null = null

        if (isMissedCallStub) {
          const isVideoCall =
            messageStubType === proto.WebMessageInfo.StubType.CALL_MISSED_VIDEO ||
            messageStubType === proto.WebMessageInfo.StubType.CALL_MISSED_GROUP_VIDEO
          callType = isOutgoingMessage ? "canceled" : "missed"
          text = buildCallText(callType, isVideoCall)
        } else {
          const normalized = unwrapMessage(msg.message)
          if (!normalized) continue

          const hasCallPayload = Boolean(normalized.call)
          if (isOutgoingMessage && !hasCallPayload) continue

          if (normalized.conversation) {
            text = normalized.conversation
          } else if (normalized.extendedTextMessage) {
            text = normalized.extendedTextMessage.text || ""
          } else if (normalized.imageMessage) {
            text = normalized.imageMessage.caption || "[Image]"
            const media = await downloadIncomingWhatsAppMedia(
              msg,
              normalized.imageMessage.mimetype || "image/jpeg",
              "image",
              {
                workspaceId,
                channelAccountId,
                externalMessageId,
              }
            )
            if (media) {
              mediaUrl = media.mediaUrl
              mediaType = media.mediaType
            }
          } else if (normalized.videoMessage) {
            text = normalized.videoMessage.caption || "[Video]"
            const media = await downloadIncomingWhatsAppMedia(
              msg,
              normalized.videoMessage.mimetype || "video/mp4",
              "video",
              {
                workspaceId,
                channelAccountId,
                externalMessageId,
              }
            )
            if (media) {
              mediaUrl = media.mediaUrl
              mediaType = media.mediaType
            }
          } else if (normalized.audioMessage) {
            text = "[Audio]"
            const media = await downloadIncomingWhatsAppMedia(
              msg,
              normalized.audioMessage.mimetype || "audio/ogg",
              "audio",
              {
                workspaceId,
                channelAccountId,
                externalMessageId,
              }
            )
            if (media) {
              mediaUrl = media.mediaUrl
              mediaType = media.mediaType
            }
          } else if (normalized.documentMessage) {
            text = normalized.documentMessage.caption || normalized.documentMessage.fileName || "[Document]"
            const media = await downloadIncomingWhatsAppMedia(
              msg,
              normalized.documentMessage.mimetype || "application/octet-stream",
              "document",
              {
                workspaceId,
                channelAccountId,
                externalMessageId,
                fileName: normalized.documentMessage.fileName,
              }
            )
            if (media) {
              mediaUrl = media.mediaUrl
              mediaType = media.mediaType
            }
          } else if (normalized.stickerMessage) {
            text = "[Sticker]"
            const media = await downloadIncomingWhatsAppMedia(
              msg,
              normalized.stickerMessage.mimetype || "image/webp",
              "sticker",
              {
                workspaceId,
                channelAccountId,
                externalMessageId,
              }
            )
            if (media) {
              mediaUrl = media.mediaUrl
              mediaType = media.mediaType
            }
          } else if (normalized.call) {
            const rawCall = normalized.call as {
              duration?: number | null
              durationSeconds?: number | null
              isVideo?: boolean
              video?: boolean
            }
            callType = isOutgoingMessage ? "outgoing" : "incoming"
            const duration = Number(rawCall.durationSeconds ?? rawCall.duration)
            callDurationSeconds = Number.isFinite(duration) && duration > 0 ? Math.floor(duration) : null
            text = buildCallText(callType, Boolean(rawCall.isVideo || rawCall.video))
          } else {
            const buttonsMsg = normalized as ButtonsResponseMessage
            if (buttonsMsg.buttonsResponseMessage?.selectedButtonId) {
              text = buttonsMsg.buttonsResponseMessage.selectedButtonId
            } else if (buttonsMsg.listResponseMessage?.singleSelectReply?.selectedRowId) {
              text = buttonsMsg.listResponseMessage.singleSelectReply.selectedRowId
            }
          }
        }

        if (!text.trim() && !mediaUrl && !callType) continue

        logger.info({
            channelAccountId,
            workspaceId,
            chatId,
            upsertType: type,
            messageId: msg.key.id,
          }, "[whatsapp] message processed")

        const contactName = msg.pushName || phone || WHATSAPP_UNKNOWN_CONTACT_NAME

        const contactAvatarUrl = await resolveWhatsAppContactAvatar(sock, chatId)
        const { contactId } = await ensureWhatsAppContact({
          workspaceId,
          chatId,
          phone,
          contactName,
          avatarUrl: contactAvatarUrl,
          logSource: "whatsapp",
        })

        const conversation = await prisma.conversation.upsert({
          where: {
            workspaceId_channelAccountId_externalChatId: {
              workspaceId,
              channelAccountId,
              externalChatId: chatId,
            },
          },
          update: {
            lastMessageAt: messageAt,
            contactId,
            channelAccountId,
          },
          create: {
            workspaceId,
            channelAccountId,
            externalChatId: chatId,
            contactId,
            lastMessageAt: messageAt,
            unreadCount: 0,
          },
        })

        const { message: savedMessage, deduped } = await createWhatsAppMessageOnce({
          workspaceId,
          conversationId: conversation.id,
          direction: isOutgoingMessage ? Direction.out : Direction.in,
          externalMessageId,
          text,
          mediaUrl,
          mediaType,
          createdAt: messageAt,
          callType,
          callDurationSeconds,
        })

        if (deduped) {
          logger.debug(
            {
              workspaceId,
              channelAccountId,
              conversationId: conversation.id,
              externalMessageId,
            },
            "[whatsapp] duplicate message ignored"
          )
          continue
        }

        if (isOutgoingMessage) {
          await resetConversationUnreadCountByConversationId({
            workspaceId,
            conversationId: conversation.id,
            source: "whatsapp_outgoing_activity",
          })
        }

        if (!isOutgoingMessage) {
          await prisma.conversation.update({
            where: { id: conversation.id },
            data: {
              unreadCount: { increment: 1 },
              lastMessageAt: messageAt,
              contactId,
            },
          })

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
      } catch (error) {
          logger.error({ err: error }, "[whatsapp] error processing message")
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
  return { key: { id: result.key.id } }
}

/**
 * Ataylab uzish (soft disconnect / qayta QR): socketni logout QILMASDAN yopadi, kutilayotgan
 * reconnect timerini bekor qiladi (yangisini rejalashtirmaydi), auth yozuvlarini to'xtatadi va
 * lease ni bo'shatadi. DB statuslariga tegmaydi — ularni chaqiruvchi (route) boshqaradi.
 */
export async function disconnectClient(channelAccountId: string): Promise<void> {
  await stopWhatsAppClientLocally(channelAccountId, { releaseLease: true, authMode: "close" })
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
