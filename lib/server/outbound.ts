import { randomUUID } from "crypto"

import { Provider, TimelineEntityType } from "@/lib/shared/prisma-enums"

import { prisma } from "./db"
import { logger } from "./logger"
import { emitEvent, recordTimelineEvent } from "./events"
import { broadcastRealtime } from "./realtime"
import { createQueue, type JobContext } from "./queue"
import { sendTelegramMessage } from "./telegram"
import {
  createWhatsAppClient,
  getConnectedClient as getWhatsAppClient,
  sendWhatsAppMessage,
  waitForWhatsAppClientConnected,
} from "./whatsapp-client"
import {
  isWhatsAppServiceConfigured,
  sendWhatsAppMessageViaService,
} from "./whatsapp-service"
import { getWhatsAppCloudPhoneNumberId } from "./whatsapp-accounts"
import { decryptSecret, SecretDecryptionError } from "./crypto"
import { sendHttpsmsMessage } from "./httpsms-client"
import { redis } from "./redis"
import {
  isZernioInboxAccount,
  sendZernioConversationMessage,
} from "./zernio-inbox-actions"

export const OUTBOUND_MESSAGE_QUEUE = "outbound-messages"
const OUTBOUND_MESSAGE_LOCK_TTL_SECONDS = 300
const OUTBOUND_MESSAGE_LOCK_PREFIX = "lock:outbound-message:"
/** Set right after the provider accepted the message, so retries never re-send it. */
const OUTBOUND_SENT_MARKER_PREFIX = "outbound:sent:"
const OUTBOUND_SENT_MARKER_TTL_SECONDS = 2 * 24 * 60 * 60
const OUTBOUND_HTTP_TIMEOUT_MS = 20_000
const OUTBOUND_MAX_ATTEMPTS = 3
const WHATSAPP_CLOUD_GRAPH_VERSION = process.env.WHATSAPP_GRAPH_API_VERSION?.trim() || "v21.0"

export type OutboundMessageJob = {
  workspaceId: string
  conversationId: string
  messageId: string
  [key: string]: string
}

/**
 * Error that must not be retried (configuration problems, unsupported provider/media,
 * disconnected account, provider 4xx). The message is marked failed immediately.
 */
export class OutboundPermanentError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "OutboundPermanentError"
  }
}

function buildMetaAttachmentPayload(media: { url: string; mediaType: string }) {
  const attachmentType = media.mediaType.startsWith("image/")
    ? "image"
    : media.mediaType.startsWith("video/")
      ? "video"
      : media.mediaType.startsWith("audio/")
        ? "audio"
        : "file"

  return {
    attachment: {
      type: attachmentType,
      payload: {
        url: media.url,
        is_reusable: true,
      },
    },
  }
}

const outboundQueue = createQueue<OutboundMessageJob>(OUTBOUND_MESSAGE_QUEUE)

type OutboundMessageLock = {
  key: string
  token: string
}

async function acquireOutboundMessageLock(messageId: string): Promise<OutboundMessageLock | null> {
  const key = `${OUTBOUND_MESSAGE_LOCK_PREFIX}${messageId}`
  const token = randomUUID()
  const result = await redis.set(key, token, {
    ex: OUTBOUND_MESSAGE_LOCK_TTL_SECONDS,
    nx: true,
  })

  return result === "OK" ? { key, token } : null
}

async function releaseOutboundMessageLock(lock: OutboundMessageLock): Promise<void> {
  try {
    await redis.eval(
      "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
      [lock.key],
      [lock.token]
    )
  } catch (error) {
    logger.warn({ err: error, key: lock.key }, "[outbound] failed to release message lock")
  }
}

type SentMarker = { externalMessageId: string | null }

async function readSentMarker(messageId: string): Promise<SentMarker | null> {
  try {
    const raw = await redis.get<unknown>(`${OUTBOUND_SENT_MARKER_PREFIX}${messageId}`)
    if (raw === null || raw === undefined) return null
    if (typeof raw === "object" && raw !== null && !Array.isArray(raw)) {
      const value = (raw as { externalMessageId?: unknown }).externalMessageId
      return { externalMessageId: typeof value === "string" && value.length > 0 ? value : null }
    }
    if (typeof raw === "string") {
      return { externalMessageId: raw.length > 0 ? raw : null }
    }
    return { externalMessageId: null }
  } catch (error) {
    logger.warn({ err: error, messageId }, "[outbound] failed to read sent marker")
    return null
  }
}

async function writeSentMarker(messageId: string, externalMessageId: string | null): Promise<void> {
  try {
    await redis.set(
      `${OUTBOUND_SENT_MARKER_PREFIX}${messageId}`,
      JSON.stringify({ externalMessageId }),
      { ex: OUTBOUND_SENT_MARKER_TTL_SECONDS }
    )
  } catch (error) {
    logger.warn({ err: error, messageId }, "[outbound] failed to write sent marker")
  }
}

async function deleteSentMarker(messageId: string): Promise<void> {
  try {
    await redis.del(`${OUTBOUND_SENT_MARKER_PREFIX}${messageId}`)
  } catch {
    // TTL cleans it up anyway
  }
}

export async function enqueueOutboundMessage(job: OutboundMessageJob) {
  await outboundQueue.add("send", job, {
    maxAttempts: OUTBOUND_MAX_ATTEMPTS,
  })
}

async function loadOutboundMessage(job: OutboundMessageJob) {
  return prisma.message.findFirst({
    where: {
      id: job.messageId,
      workspaceId: job.workspaceId,
      conversationId: job.conversationId,
    },
    include: {
      conversation: {
        include: { channelAccount: true },
      },
    },
  })
}

type OutboundMessageRecord = NonNullable<Awaited<ReturnType<typeof loadOutboundMessage>>>
type OutboundConversation = OutboundMessageRecord["conversation"]
type OutboundChannelAccount = OutboundConversation["channelAccount"]

type OutboundSendResult = {
  externalMessageId: string | null
  /** Value used for the timeline payload `provider` field (kept identical to the previous behaviour). */
  timelineProvider: string
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "P2002"
  )
}

function decryptOrRaw(value: string): string {
  // decryptSecret eski plaintext qiymatlarni o'zgarishsiz qaytaradi; shifrlangan qiymat
  // ochilmasa — ciphertext'ni tashqi API'ga token sifatida yubormaymiz.
  try {
    return decryptSecret(value)
  } catch (error) {
    if (error instanceof SecretDecryptionError) {
      throw new OutboundPermanentError("Kanal kalitini ochib bo'lmadi — integratsiyani qayta ulang")
    }
    throw error
  }
}

function isWhatsAppCloudAccount(account: OutboundChannelAccount): boolean {
  const credentials = account.credentials
  return (
    !!credentials &&
    typeof credentials === "object" &&
    !Array.isArray(credentials) &&
    (credentials as Record<string, unknown>).integrationType === "cloud_api"
  )
}

function resolveWhatsAppCloudCredentials(account: OutboundChannelAccount): {
  phoneNumberId: string | null
  accessToken: string | null
} {
  const phoneNumberId =
    getWhatsAppCloudPhoneNumberId(account.credentials) || account.externalId || null

  const stored = account.accessTokenEncrypted
  let accessToken: string | null = null
  if (stored && stored !== "ENV_CONFIGURED") {
    try {
      accessToken = decryptSecret(stored)
    } catch {
      accessToken = null
    }
  } else {
    // Legacy accounts connected with the global env configuration.
    accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim() || null
  }

  return { phoneNumberId, accessToken }
}

function toWhatsAppCloudRecipient(externalChatId: string): string {
  const base = externalChatId.includes("@") ? externalChatId.split("@")[0] : externalChatId
  return base.replace(/[^\d]/g, "")
}

async function postWhatsAppCloudMessage(
  phoneNumberId: string,
  accessToken: string,
  body: Record<string, unknown>
): Promise<string> {
  let res: Response
  try {
    res = await fetch(
      `https://graph.facebook.com/${WHATSAPP_CLOUD_GRAPH_VERSION}/${encodeURIComponent(phoneNumberId)}/messages`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", ...body }),
        signal: AbortSignal.timeout(OUTBOUND_HTTP_TIMEOUT_MS),
      }
    )
  } catch (error) {
    // network error / timeout -> retryable
    throw error instanceof Error ? error : new Error(String(error))
  }

  const payload = (await res.json().catch(() => ({}))) as {
    messages?: Array<{ id?: string }>
    error?: { message?: string; code?: number }
  }

  if (!res.ok) {
    const message = payload.error?.message || `WhatsApp Cloud API send failed (${res.status})`
    if (res.status >= 400 && res.status < 500 && res.status !== 429) {
      throw new OutboundPermanentError(message)
    }
    throw new Error(message)
  }

  const id = payload.messages?.[0]?.id
  if (!id) {
    throw new OutboundPermanentError("WhatsApp Cloud API returned no message id")
  }
  return id
}

async function sendWhatsAppCloudApiMessage(
  account: OutboundChannelAccount,
  externalChatId: string,
  message: OutboundMessageRecord
): Promise<string> {
  const { phoneNumberId, accessToken } = resolveWhatsAppCloudCredentials(account)
  if (!phoneNumberId || !accessToken) {
    throw new OutboundPermanentError("WhatsApp Cloud API credentials missing")
  }

  const to = toWhatsAppCloudRecipient(externalChatId)
  if (!to) {
    throw new OutboundPermanentError("WhatsApp Cloud API recipient missing")
  }

  const text = message.text ?? ""
  if (message.mediaUrl && message.mediaType) {
    const mediaType = message.mediaType
    const caption = text.trim().length > 0 ? text : undefined

    if (mediaType.startsWith("audio/")) {
      const id = await postWhatsAppCloudMessage(phoneNumberId, accessToken, {
        to,
        type: "audio",
        audio: { link: message.mediaUrl },
      })
      if (caption) {
        // Audio messages cannot carry a caption; send text separately (best effort, so a
        // failure here never triggers a retry that would re-send the audio).
        await postWhatsAppCloudMessage(phoneNumberId, accessToken, {
          to,
          type: "text",
          text: { body: caption, preview_url: false },
        }).catch((error: unknown) => {
          logger.warn({ err: error, messageId: message.id }, "[outbound] whatsapp cloud caption send failed")
        })
      }
      return id
    }

    const type = mediaType.startsWith("image/")
      ? "image"
      : mediaType.startsWith("video/")
        ? "video"
        : "document"

    const mediaObject: Record<string, unknown> = { link: message.mediaUrl }
    if (caption) mediaObject.caption = caption
    if (type === "document") {
      const fileName = (() => {
        try {
          const last = new URL(message.mediaUrl).pathname.split("/").pop()
          return last ? decodeURIComponent(last) : "attachment"
        } catch {
          return "attachment"
        }
      })()
      mediaObject.filename = fileName
    }

    return postWhatsAppCloudMessage(phoneNumberId, accessToken, {
      to,
      type,
      [type]: mediaObject,
    })
  }

  if (text.trim().length === 0) {
    throw new OutboundPermanentError("WhatsApp Cloud API: empty message")
  }

  return postWhatsAppCloudMessage(phoneNumberId, accessToken, {
    to,
    type: "text",
    text: { body: text, preview_url: false },
  })
}

/**
 * Sends the message through the provider. Throws OutboundPermanentError for
 * non-retryable problems; any other error is treated as transient (retried).
 */
async function sendViaProvider(
  job: OutboundMessageJob,
  message: OutboundMessageRecord,
  conversation: OutboundConversation
): Promise<OutboundSendResult> {
  const account = conversation.channelAccount
  const provider = account.provider

  if (account.status === "disconnected") {
    throw new OutboundPermanentError("channel_account_disconnected")
  }

  if (
    (provider === Provider.instagram || provider === Provider.facebook) &&
    isZernioInboxAccount(account)
  ) {
    const result = await sendZernioConversationMessage({
      account,
      conversationId: conversation.externalChatId,
      text: message.text,
      mediaUrl: message.mediaUrl,
      mediaType: message.mediaType,
    })
    return {
      externalMessageId: result?.data?.messageId ?? message.id,
      timelineProvider: provider,
    }
  }

  if (provider === Provider.telegram) {
    const MAX_TELEGRAM_MESSAGE_LENGTH = 4096
    const textToSend = message.text.length > MAX_TELEGRAM_MESSAGE_LENGTH
      ? message.text.slice(0, MAX_TELEGRAM_MESSAGE_LENGTH - 3) + '...'
      : message.text

    const result = await sendTelegramMessage(
      account.id,
      conversation.externalChatId,
      textToSend,
      message.mediaUrl ? { url: message.mediaUrl } : undefined
    )

    if (!result || !result.id) {
      // Unknown delivery state: do not retry (could duplicate), surface as failed.
      throw new OutboundPermanentError("Failed to send telegram message: no result")
    }

    return {
      externalMessageId: result.externalMessageId?.toString() || result.id,
      timelineProvider: "telegram",
    }
  }

  if (provider === Provider.whatsapp) {
    const media =
      message.mediaUrl && message.mediaType
        ? { url: message.mediaUrl, mediaType: message.mediaType }
        : undefined

    if (isWhatsAppCloudAccount(account)) {
      const externalMessageId = await sendWhatsAppCloudApiMessage(account, conversation.externalChatId, message)
      return { externalMessageId, timelineProvider: "whatsapp" }
    }

    let externalMessageId: string | undefined

    if (isWhatsAppServiceConfigured()) {
      const result = await sendWhatsAppMessageViaService(
        account.id,
        conversation.externalChatId,
        message.text,
        media
      )
      externalMessageId = result.messageId
    } else {
      let client = await getWhatsAppClient(account.id)

      if (!client) {
        await createWhatsAppClient(account.id, job.workspaceId).catch(() => {})
        client = await waitForWhatsAppClientConnected(account.id, 20000)
      }

      if (!client) {
        throw new Error("WhatsApp client not connected")
      }

      const result = await sendWhatsAppMessage(
        account.id,
        conversation.externalChatId,
        message.text,
        media
      )
      externalMessageId = result?.key?.id || undefined
    }

    if (!externalMessageId) {
      // Provider accepted the call but returned no id: delivery state unknown, don't re-send.
      throw new OutboundPermanentError("whatsapp_send_failed")
    }

    return { externalMessageId, timelineProvider: "whatsapp" }
  }

  if (provider === Provider.httpsms) {
    if (!account.accessTokenEncrypted) {
      throw new OutboundPermanentError("httpsms api key missing")
    }
    const apiKey = decryptOrRaw(account.accessTokenEncrypted)

    const creds = account.credentials as { encrypted?: boolean; phoneNumber?: string } | null
    const from = account.externalId || creds?.phoneNumber
    if (!from) {
      throw new OutboundPermanentError("httpsms phone number missing")
    }

    const requestId = message.id
    const result = await sendHttpsmsMessage({
      apiKey,
      from,
      to: conversation.externalChatId,
      content: message.text,
      encrypted: creds?.encrypted ?? false,
      requestId,
    })

    return {
      externalMessageId: result.id || result.requestId || requestId,
      timelineProvider: "httpsms",
    }
  }

  if (provider === Provider.instagram) {
    const creds = account.credentials as {
      igUserId?: string
      instagramAccountId?: string
    } | null
    const igUserId =
      creds?.igUserId ||
      creds?.instagramAccountId ||
      account.externalId ||
      undefined
    if (!igUserId || !account.accessTokenEncrypted) {
      throw new OutboundPermanentError("Instagram credentials missing")
    }

    const accessToken = decryptOrRaw(account.accessTokenEncrypted)
    const recipientId = conversation.externalChatId

    const res = await fetch(
      `https://graph.facebook.com/v21.0/${igUserId}/messages`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          recipient: { id: recipientId },
          message:
            message.mediaUrl && message.mediaType
              ? buildMetaAttachmentPayload({
                  url: message.mediaUrl,
                  mediaType: message.mediaType,
                })
              : { text: message.text },
        }),
        signal: AbortSignal.timeout(OUTBOUND_HTTP_TIMEOUT_MS),
      }
    )

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}))
      const errMsg = (errBody as { error?: { message?: string } }).error?.message || "Instagram send failed"
      if (res.status >= 400 && res.status < 500 && res.status !== 429) {
        throw new OutboundPermanentError(errMsg)
      }
      throw new Error(errMsg)
    }

    const resData = await res.json().catch(() => ({})) as { message_id?: string }
    return {
      externalMessageId: resData.message_id ?? null,
      timelineProvider: "instagram",
    }
  }

  if (provider === Provider.tiktok) {
    if (message.mediaUrl) {
      throw new OutboundPermanentError("TikTok media outbound is not supported yet")
    }
    if (!account.accessTokenEncrypted) {
      throw new OutboundPermanentError("TikTok access token missing")
    }
    if (!account.externalId) {
      throw new OutboundPermanentError("TikTok Business ID missing")
    }

    const accessToken = decryptOrRaw(account.accessTokenEncrypted)

    const { sendTikTokMessage } = await import("./tiktok-client")
    const result = await sendTikTokMessage(
      accessToken,
      account.externalId,
      conversation.externalChatId,
      message.text
    )

    return {
      externalMessageId: result?.message_id?.toString() ?? null,
      timelineProvider: "tiktok",
    }
  }

  throw new OutboundPermanentError("unsupported provider")
}

async function markMessageSent(messageId: string, externalMessageId: string | null): Promise<void> {
  try {
    await prisma.message.update({
      where: { id: messageId },
      data: {
        status: "sent",
        ...(externalMessageId ? { externalMessageId } : {}),
      },
    })
  } catch (error) {
    if (!externalMessageId || !isUniqueConstraintError(error)) {
      throw error
    }
    // An echo / sync row with this provider id already exists: the provider accepted our
    // message, so reconcile it as sent instead of marking a delivered message failed.
    logger.warn(
      { messageId, externalMessageId },
      "[outbound] externalMessageId already stored by echo/sync, reconciling as sent"
    )
    await prisma.message.update({
      where: { id: messageId },
      data: { status: "sent" },
    })
  }
}

async function finalizeSentMessage(
  job: OutboundMessageJob,
  message: OutboundMessageRecord,
  conversation: OutboundConversation,
  result: OutboundSendResult
): Promise<void> {
  // Must succeed (throws -> job retry; the sent marker prevents a re-send).
  await markMessageSent(message.id, result.externalMessageId)

  const provider = conversation.channelAccount.provider

  // Everything below is best-effort: the message is delivered and recorded as sent.
  try {
    // Only move lastMessageAt forward (never overwrite a newer inbound timestamp).
    await prisma.conversation.updateMany({
      where: {
        id: conversation.id,
        workspaceId: job.workspaceId,
        OR: [{ lastMessageAt: null }, { lastMessageAt: { lt: message.createdAt } }],
      },
      data: { lastMessageAt: message.createdAt },
    })
  } catch (error) {
    logger.warn({ err: error, messageId: message.id }, "[outbound] failed to advance lastMessageAt")
  }

  try {
    await recordTimelineEvent({
      workspaceId: job.workspaceId,
      entityType: TimelineEntityType.conversation,
      entityId: conversation.id,
      type: "conversation.message_sent",
      payload: {
        provider: result.timelineProvider,
        messageId: message.id,
        externalMessageId: result.externalMessageId ?? undefined,
        text: message.text,
      },
    })
  } catch (error) {
    logger.warn({ err: error, messageId: message.id }, "[outbound] failed to record timeline event")
  }

  try {
    await emitEvent({
      name: "message.sent",
      workspaceId: job.workspaceId,
      entityType: TimelineEntityType.conversation,
      entityId: conversation.id,
      payload: {
        conversationId: conversation.id,
        messageId: message.id,
        channel: provider,
      },
    })
  } catch (error) {
    logger.warn({ err: error, messageId: message.id }, "[outbound] failed to emit message.sent")
  }

  void broadcastRealtime(job.workspaceId, {
    type: "message.sent",
    payload: {
      conversationId: conversation.id,
      messageId: message.id,
      status: "sent",
    },
  }).catch((error: unknown) => {
    logger.warn({ err: error, messageId: message.id }, "[outbound] realtime broadcast failed")
  })

  await deleteSentMarker(message.id)
}

async function markMessageFailed(job: OutboundMessageJob, messageId: string, conversationId: string) {
  // Conditional update: never downgrade a message that was concurrently marked sent.
  await prisma.message.updateMany({
    where: { id: messageId, workspaceId: job.workspaceId, status: "pending" },
    data: { status: "failed" },
  })
  void broadcastRealtime(job.workspaceId, {
    type: "message.sent",
    payload: {
      conversationId,
      messageId,
      status: "failed",
    },
  }).catch((error: unknown) => {
    logger.warn({ err: error, messageId }, "[outbound] realtime broadcast failed")
  })
}

export async function processOutboundMessage(job: OutboundMessageJob, context?: JobContext) {
  // Lock first, then read the status, so two consumers can never both see "pending".
  const lock = await acquireOutboundMessageLock(job.messageId)
  if (!lock) {
    logger.warn({ messageId: job.messageId, queueJob: job }, "[outbound] message is already being processed")
    throw new Error("outbound_message_already_processing")
  }

  try {
    const message = await loadOutboundMessage(job)

    if (!message || !message.conversation || !message.conversation.channelAccount) {
      logger.warn({ job }, "[outbound] message or conversation missing")
      return
    }
    if (message.status !== "pending") {
      logger.debug({ messageId: message.id, status: message.status }, "[outbound] skip non-pending message")
      return
    }

    const conversation = message.conversation
    const provider = conversation.channelAccount.provider

    const marker = await readSentMarker(message.id)
    let result: OutboundSendResult
    if (marker) {
      // A previous attempt delivered the message but failed to persist the outcome.
      result = { externalMessageId: marker.externalMessageId, timelineProvider: provider }
      logger.info({ messageId: message.id }, "[outbound] message already delivered, finalizing")
    } else {
      try {
        result = await sendViaProvider(job, message, conversation)
      } catch (err) {
        const permanent = err instanceof OutboundPermanentError
        const isFinalAttempt = permanent || !context || context.isFinalAttempt

        if (!isFinalAttempt) {
          // Keep the message pending; the queue retries with backoff.
          logger.warn(
            { job, err, attempt: context?.attempt, maxAttempts: context?.maxAttempts, provider },
            "[outbound] send failed, will retry"
          )
          throw err
        }

        logger.error({ job, err, provider, permanent }, "[outbound] send failed")
        await markMessageFailed(job, message.id, conversation.id)
        if (permanent) {
          return
        }
        throw err
      }
      await writeSentMarker(message.id, result.externalMessageId)
    }

    await finalizeSentMessage(job, message, conversation, result)
  } finally {
    await releaseOutboundMessageLock(lock)
  }
}
