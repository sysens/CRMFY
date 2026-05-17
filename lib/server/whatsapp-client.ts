import {
  Browsers,
  DisconnectReason,
  WASocket,
  fetchLatestWaWebVersion,
  proto,
  downloadMediaMessage,
} from "@whiskeysockets/baileys"
import type { WAMessage, ChatUpdate, MessageUserReceiptUpdate } from "@whiskeysockets/baileys"
import makeWASocket from "@whiskeysockets/baileys"
import { Boom } from "@hapi/boom"
import { PrismaClientKnownRequestError } from "@prisma/client/runtime/library"
import { prisma } from "./db"
import { Direction, MessageStatus, Provider, TimelineEntityType } from "@/lib/shared/prisma-enums"
import { emitEvent, recordTimelineEvent } from "./events"
import { ensureLeadSource } from "./lead-sources"
import { ensureLeadForConversation } from "./services/inbox-lead-bridge"
import { broadcastToWorkspace } from "./realtime"
import { getPrismaAuthState } from "./whatsapp-auth-state"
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
const reconnectTimers = new Map<string, NodeJS.Timeout>()
const reconnectAttempts = new Map<string, number>()
const WA_VERSION_CACHE_TTL_MS = 6 * 60 * 60 * 1000
const WHATSAPP_RECONNECT_BASE_DELAY_MS = 5_000
const WHATSAPP_RECONNECT_MAX_DELAY_MS = 2 * 60 * 1000

let cachedWaVersion: [number, number, number] | null = null
let cachedWaVersionAt = 0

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

export async function createWhatsAppClient(
  channelAccountId: string,
  workspaceId: string,
  onConnected?: (jid: string, name: string) => void,
  onDisconnected?: () => void
): Promise<WASocket> {
  const existing = activeClients.get(channelAccountId) ?? pendingClients.get(channelAccountId)
  if (existing) return existing

  const { state, saveCreds } = await getPrismaAuthState(channelAccountId)
  const waVersion = await getWhatsAppWebVersion()

  const sock = makeWASocket({
    auth: state,
    printQRInTerminal: false,
    browser: Browsers.ubuntu("Chrome"),
    version: waVersion,
  })

  // keep a reference while pairing/connecting so it doesn't get GC'd
  pendingClients.set(channelAccountId, sock)

  sock.ev.on("creds.update", saveCreds)

  sock.ev.on("connection.update", async (update) => {
    const { connection, lastDisconnect, qr } = update

    if (qr) {
        logger.info({ channelAccountId }, "[whatsapp] new qr code generated")
        await prisma.whatsAppSession
          .update({
            where: { channelAccountId },
            data: { qrCode: qr, status: "qr_ready" },
          })
          .catch((err: unknown) =>
            logger.error({ err, channelAccountId }, "[whatsapp] failed to update qr in db")
          )

      await prisma.channelAccount
        .update({
          where: { id: channelAccountId },
          data: { status: "connecting" },
        })
        .catch(() => {})
    }

    if (connection === "connecting" && !qr) {
      await prisma.whatsAppSession
        .updateMany({
          where: {
            channelAccountId,
            status: { not: "qr_ready" },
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

      pendingClients.delete(channelAccountId)
      activeClients.delete(channelAccountId)

      if (isQrPairingExhausted) {
        clearWhatsAppReconnect(channelAccountId)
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
        logger.info(
          { channelAccountId, statusCode },
          "[whatsapp] QR pairing expired; reconnect loop stopped until user requests a new QR"
        )
        onDisconnected?.()
        return
      }

      if (shouldReconnect) {
        await markWhatsAppReconnecting(channelAccountId)
        scheduleWhatsAppReconnect(channelAccountId, workspaceId)
      } else {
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

        onDisconnected?.()
      }

      return
    }

    if (connection === "open") {
        logger.info({ channelAccountId }, "[whatsapp] connected")

      pendingClients.delete(channelAccountId)
      activeClients.set(channelAccountId, sock)
      clearWhatsAppReconnect(channelAccountId)

      const me = sock.user
      const jid = me?.id || ""
      const name = me?.name || me?.verifiedName || jid.split("@")[0]
      const previousSession = await prisma.whatsAppSession.findUnique({
        where: { channelAccountId },
        select: { status: true },
      }).catch(() => null)

      await prisma.whatsAppSession
        .update({
          where: { channelAccountId },
          data: {
            status: "connected",
            connectedJid: jid,
            connectedName: name,
            qrCode: null,
            lastSyncAt: new Date(),
          },
        })
        .catch(() => {})

      await prisma.channelAccount
        .update({
          where: { id: channelAccountId },
          data: { status: "connected", name: `WhatsApp (${name})` },
        })
        .catch(() => {})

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

      onConnected?.(jid, name)
      setupMessageHandler(sock, channelAccountId, workspaceId)
    }
  })

  return sock
}

async function reconnectWhatsApp(channelAccountId: string, workspaceId: string): Promise<void> {
  try {
    await createWhatsAppClient(channelAccountId, workspaceId)
  } catch (error) {
    logger.error({ err: error }, "[whatsapp] reconnect failed")
    scheduleWhatsAppReconnect(channelAccountId, workspaceId)
  }
}

async function markWhatsAppReconnecting(channelAccountId: string): Promise<void> {
  await Promise.allSettled([
    prisma.whatsAppSession.update({
      where: { channelAccountId },
      data: { status: "reconnecting", qrCode: null },
    }),
    prisma.channelAccount.update({
      where: { id: channelAccountId },
      data: { status: "reconnecting" },
    }),
  ])
}

function scheduleWhatsAppReconnect(channelAccountId: string, workspaceId: string): void {
  if (reconnectTimers.has(channelAccountId)) return

  const nextAttempt = (reconnectAttempts.get(channelAccountId) ?? 0) + 1
  reconnectAttempts.set(channelAccountId, nextAttempt)
  const delayMs = Math.min(
    WHATSAPP_RECONNECT_BASE_DELAY_MS * 2 ** Math.min(nextAttempt - 1, 6),
    WHATSAPP_RECONNECT_MAX_DELAY_MS
  )

  logger.warn({ channelAccountId, attempt: nextAttempt, delayMs }, "[whatsapp] reconnect scheduled")
  const timer = setTimeout(() => {
    reconnectTimers.delete(channelAccountId)
    void reconnectWhatsApp(channelAccountId, workspaceId)
  }, delayMs)
  reconnectTimers.set(channelAccountId, timer)
}

function clearWhatsAppReconnect(channelAccountId: string): void {
  const timer = reconnectTimers.get(channelAccountId)
  if (timer) {
    clearTimeout(timer)
    reconnectTimers.delete(channelAccountId)
  }
  reconnectAttempts.delete(channelAccountId)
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
  senderId: string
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
        phone: input.senderId,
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

    const existingContact = await prisma.contact.findFirst({
      where: {
        workspaceId: input.workspaceId,
        phone: input.senderId,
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

async function ensureWhatsAppContact(input: EnsureWhatsAppContactInput): Promise<{ contactId: string }> {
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

  const phoneIdentity = await findWhatsAppIdentityByPhone(input.workspaceId, input.senderId)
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

  const existingContact = await prisma.contact.findFirst({
    where: {
      workspaceId: input.workspaceId,
      phone: input.senderId,
    },
    select: {
      id: true,
      avatarUrl: true,
    },
  })

  const contact = existingContact ?? (await createWhatsAppContact(input))

  const identity = await createWhatsAppIdentityForContact({
    workspaceId: input.workspaceId,
    contactId: contact.id,
    chatId: input.chatId,
    phone: input.senderId,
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
  const senderId = chatId.split("@")[0] || chatId
  const contactName = input.senderName?.trim() || senderId
  const contactAvatarUrl = sanitizeExternalImageUrl(input.avatarUrl)

  const { contactId } = await ensureWhatsAppContact({
    workspaceId: input.workspaceId,
    chatId,
    senderId,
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

function setupMessageHandler(sock: WASocket, channelAccountId: string, workspaceId: string): void {
  const myJid = sock.user?.id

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
    if (type !== "notify") return

    for (const msg of messages) {
      try {
        const messageStubType = typeof msg.messageStubType === "number" ? msg.messageStubType : null
        const isMissedCallStub = messageStubType !== null && MISSED_CALL_STUB_TYPES.has(messageStubType)
        if (!msg.message && !isMissedCallStub) continue

        let chatId = msg.key.remoteJid
        const participantJid = msg.key.participant

        if (!chatId) continue

        if (myJid && chatId === myJid && participantJid) {
          chatId = participantJid
        }

        if (!chatId) continue
        if (chatId.endsWith("@g.us") || chatId.endsWith("@broadcast") || chatId.endsWith("@newsletter")) continue
        if (myJid && chatId === myJid) continue

        const senderId = chatId.split("@")[0]
        const messageAt = parseWhatsAppTimestamp(msg.messageTimestamp)
        const isOutgoingMessage = Boolean(msg.key.fromMe)
        const externalMessageId = msg.key.id || `${chatId}-${messageAt.getTime()}`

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
            senderId,
            messageId: msg.key.id,
          }, "[whatsapp] message processed")

        let contactName = senderId
        const pushName = msg.pushName
        if (pushName) {
          contactName = pushName
        }

        const contactAvatarUrl = await resolveWhatsAppContactAvatar(sock, chatId)
        const { contactId } = await ensureWhatsAppContact({
          workspaceId,
          chatId,
          senderId,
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

export async function disconnectClient(channelAccountId: string): Promise<void> {
  const client = activeClients.get(channelAccountId) ?? pendingClients.get(channelAccountId)
  if (client) {
    try {
      client.ev.removeAllListeners("connection.update")
      client.ev.removeAllListeners("creds.update")
      client.end(undefined)
    } catch (error) {
      logger.debug({ err: error, channelAccountId }, "[whatsapp] failed to end client during disconnect")
    }
    activeClients.delete(channelAccountId)
    pendingClients.delete(channelAccountId)
  }
}

export async function initializeAllWhatsAppClients(): Promise<void> {
  const sessions = await prisma.whatsAppSession.findMany({
    where: { status: "connected" },
  })

  for (const session of sessions) {
    try {
      await createWhatsAppClient(
          session.channelAccountId,
          session.workspaceId,
          () => logger.info({ channelAccountId: session.channelAccountId }, "[whatsapp] reconnected"),
          () => logger.info({ channelAccountId: session.channelAccountId }, "[whatsapp] disconnected")
        )
      } catch (error) {
        logger.error({ err: error, channelAccountId: session.channelAccountId }, "[whatsapp] failed to initialize")
      }
  }
}

export { activeClients }
