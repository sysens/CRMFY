import { randomUUID } from "crypto"

import { Provider, TimelineEntityType } from "@/lib/shared/prisma-enums"

import { prisma } from "./db"
import { logger } from "./logger"
import { emitEvent, recordTimelineEvent } from "./events"
import { broadcastRealtime } from "./realtime"
import { createQueue, JobDeferredError, type JobContext } from "./queue"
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
import { resolveAllowedOutboundAttachmentUrl } from "./inbox/attachment-url"
import { getWhatsAppCloudPhoneNumberId, WHATSAPP_CLOUD_GRAPH_VERSION } from "./whatsapp-accounts"
import { describeWhatsAppCloudError } from "./whatsapp-cloud-errors"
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
/** About 10 minutes of backoff in total: long enough for a reconnect or a service restart. */
const OUTBOUND_MAX_ATTEMPTS = 8
/** Failures that may hide a delivery (timeouts, lost responses) stop earlier to limit duplicates. */
const OUTBOUND_MAX_UNCONFIRMED_ATTEMPTS = 3
/** Slightly longer than all retries of one message, so a stuck row cannot block its chat for good. */
const OUTBOUND_ORDER_WINDOW_MS = 15 * 60_000
const OUTBOUND_ORDER_RECHECK_MS = 5_000
/** Messages written in a row usually wait only for a send that is running right now. */
const OUTBOUND_ORDER_FRESH_MS = 30_000
const OUTBOUND_ORDER_FRESH_RECHECK_MS = 1_000
/** A longer pause than this is reported to the operator: the message would arrive out of context. */
const TELEGRAM_FLOOD_MAX_WAIT_MS = 60 * 60_000
/** Connection never opened. The last two are the names older Bun versions use. */
const UNREACHABLE_ERROR_CODES = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ConnectionRefused",
  "FailedToOpenSocket",
])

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
  /** `reason` is shown to the operator; pass it when the message is a raw provider text. */
  constructor(
    message: string,
    readonly reason: string | null = message
  ) {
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

const outboundQueue = createQueue<OutboundMessageJob>(OUTBOUND_MESSAGE_QUEUE, {
  onAbandoned: settleAbandonedMessage,
})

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
  try {
    await outboundQueue.add("send", job, {
      maxAttempts: OUTBOUND_MAX_ATTEMPTS,
    })
  } catch (error) {
    // Without a job nothing would ever send it, and a pending row holds back newer messages.
    await markMessageFailed(job, job.messageId, job.conversationId, "Xabar navbatga qo'yilmadi. Qayta yuboring").catch((markError: unknown) => {
      logger.error({ err: markError, job }, "[outbound] failed to mark unqueued message as failed")
    })
    throw error
  }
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

async function hasOlderPendingMessage(message: OutboundMessageRecord): Promise<boolean> {
  const count = await prisma.message.count({
    where: {
      workspaceId: message.workspaceId,
      conversationId: message.conversationId,
      direction: "out",
      status: "pending",
      deletedAt: null,
      createdAt: { gte: new Date(Date.now() - OUTBOUND_ORDER_WINDOW_MS) },
      // Attachments of one send can share a millisecond, so ties follow the id, like the chat list.
      OR: [
        { createdAt: { lt: message.createdAt } },
        { createdAt: message.createdAt, id: { lt: message.id } },
      ],
    },
  })
  return count > 0
}

/** True only when the provider certainly did not take the message, so more retries cannot duplicate it. */
function isKnownUndelivered(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  const { code, status, cause } = error as Error & { code?: unknown; status?: unknown; cause?: unknown }
  const networkCode = code ?? (cause as { code?: unknown } | null | undefined)?.code
  return (
    error.message === "WhatsApp client not connected" ||
    status === 429 ||
    status === 503 ||
    (typeof networkCode === "string" && UNREACHABLE_ERROR_CODES.has(networkCode))
  )
}

/** The text next to the red cross in the chat. Raw provider texts stay in the log. */
function describeFailure(error: unknown): string | null {
  if (!(error instanceof Error)) return null
  const { reason, status } = error as Error & { reason?: unknown; status?: unknown }
  if (typeof reason === "string") return reason
  if (status === 401 || status === 403) return "Kanal ruxsati tugagan yoki noto'g'ri. Sozlamalarda uni qayta ulang"
  if (status === 429) return "Kanal yuborish limitiga yetdi. Birozdan keyin qayta yuboring"
  if (isKnownUndelivered(error)) return "Kanalga ulanib bo'lmadi. Birozdan keyin qayta yuboring"
  if (error.name === "TimeoutError") return noAnswerReason("Kanal")
  return null
}

function noAnswerReason(channel: string): string {
  return `${channel} javob bermadi. Qayta yuborishdan oldin xabar yetib bormaganini tekshiring`
}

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

/** Uploads keep the original file name as the last part of their URL. */
function fileNameFromUrl(url: string): string | undefined {
  try {
    return decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "") || undefined
  } catch {
    return undefined
  }
}

/** Rate limits of the app, the business account, the number and the customer pair: Meta may answer them with HTTP 400. */
const WHATSAPP_RATE_LIMIT_CODES = new Set([4, 80007, 130429, 131056])

function toWhatsAppCloudRecipient(externalChatId: string): { to: string } | { recipient: string } | null {
  // A customer with a hidden number is addressed by a user id such as "US.13491208655302741918".
  if (/^[A-Z]{2}\./.test(externalChatId)) return { recipient: externalChatId }

  const to = externalChatId.split("@")[0].replace(/[^\d]/g, "")
  return to ? { to } : null
}

/** WhatsApp takes images up to 5 MB; the same file is delivered as a document up to 100 MB. */
async function isTooLargeForWhatsAppImage(mediaUrl: string, workspaceId: string): Promise<boolean> {
  const url = resolveAllowedOutboundAttachmentUrl(mediaUrl, workspaceId)
  if (!url) return false
  const res = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(5_000) }).catch(() => null)
  return Number(res?.headers.get("content-length") ?? 0) > 5 * 1024 * 1024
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
    const isRateLimited = res.status === 429 || WHATSAPP_RATE_LIMIT_CODES.has(payload.error?.code ?? 0)
    if (res.status >= 400 && res.status < 500 && !isRateLimited) {
      throw new OutboundPermanentError(message, describeWhatsAppCloudError(payload.error?.code))
    }
    throw Object.assign(new Error(message), { status: isRateLimited ? 429 : res.status })
  }

  const id = payload.messages?.[0]?.id
  if (!id) {
    throw new OutboundPermanentError(noAnswerReason("WhatsApp"))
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
    throw new OutboundPermanentError("WhatsApp kaliti topilmadi. Sozlamalarda WhatsApp'ni qayta ulang")
  }

  const recipient = toWhatsAppCloudRecipient(externalChatId)
  if (!recipient) {
    throw new OutboundPermanentError("Mijozning WhatsApp raqami noto'g'ri")
  }

  const text = message.text ?? ""
  if (message.mediaUrl && message.mediaType) {
    const mediaType = message.mediaType
    const caption = text.trim().length > 0 ? text : undefined

    if (mediaType.startsWith("audio/")) {
      const id = await postWhatsAppCloudMessage(phoneNumberId, accessToken, {
        ...recipient,
        type: "audio",
        audio: { link: message.mediaUrl },
      })
      if (caption) {
        // Audio messages cannot carry a caption; send text separately (best effort, so a
        // failure here never triggers a retry that would re-send the audio).
        await postWhatsAppCloudMessage(phoneNumberId, accessToken, {
          ...recipient,
          type: "text",
          text: { body: caption, preview_url: false },
        }).catch((error: unknown) => {
          logger.warn({ err: error, messageId: message.id }, "[outbound] whatsapp cloud caption send failed")
        })
      }
      return id
    }

    const isImage =
      mediaType.startsWith("image/") && !(await isTooLargeForWhatsAppImage(message.mediaUrl, message.workspaceId))
    const type = isImage ? "image" : mediaType.startsWith("video/") ? "video" : "document"

    const mediaObject: Record<string, unknown> = { link: message.mediaUrl }
    if (caption) mediaObject.caption = caption
    if (type === "document") {
      mediaObject.filename = fileNameFromUrl(message.mediaUrl) ?? "attachment"
    }

    return postWhatsAppCloudMessage(phoneNumberId, accessToken, {
      ...recipient,
      type,
      [type]: mediaObject,
    })
  }

  if (text.trim().length === 0) {
    throw new OutboundPermanentError("Xabar bo'sh")
  }

  return postWhatsAppCloudMessage(phoneNumberId, accessToken, {
    ...recipient,
    type: "text",
    text: { body: text, preview_url: false },
  })
}

/**
 * A refusal, or a server error after which the customer may already have the message: Zernio
 * frees the idempotency key then, so a retry could deliver twice. 503 follows isKnownUndelivered.
 */
function isFinalZernioError(error: unknown): error is Error & { status: number } {
  const status = error instanceof Error ? (error as Error & { status?: unknown }).status : undefined
  return typeof status === "number" && status >= 400 && ![408, 409, 429, 503].includes(status)
}

function describeZernioRefusal(error: Error & { status: number; data?: { code?: unknown } }): string | null {
  if (error.status === 402) return "Zernio hisobi to'xtatilgan. Zernio'da to'lov holatini tekshiring"
  if (error.data?.code === "platform_api_error") {
    return "Ijtimoiy tarmoq xabarni qabul qilmadi. Mijoz oxirgi 24 soatda yozmagan bo'lsa, u yozgach qayta yuboring"
  }
  return describeFailure(error)
}

/**
 * Telegram's refusals are final, and a flood limit names the pause after which it accepts messages
 * again. TelegramMessageError carries a text that was written for the operator.
 */
function toTelegramSendError(error: unknown, queuedAt: number): unknown {
  if (!(error instanceof Error) || error.name !== "TelegramMessageError") return error
  const { retryable, waitSeconds, details } = error as Error & {
    retryable?: boolean
    waitSeconds?: number
    details?: { code?: unknown }
  }
  // The account is still connecting after a restart of telegram-service: nothing was sent, so every attempt is safe.
  if (details?.code === "CLIENT_NOT_FOUND") return Object.assign(error, { status: 503 })
  if (waitSeconds) {
    const waitMs = waitSeconds * 1000
    return Date.now() + waitMs - queuedAt <= TELEGRAM_FLOOD_MAX_WAIT_MS
      ? new JobDeferredError("telegram_flood_wait", waitMs)
      : new OutboundPermanentError(error.message)
  }
  return retryable === false
    ? new OutboundPermanentError(error.message)
    : Object.assign(error, { reason: error.message })
}

/**
 * Sends the message through the provider. Throws OutboundPermanentError for
 * non-retryable problems; any other error is treated as transient (retried).
 */
async function sendViaProvider(
  job: OutboundMessageJob,
  message: OutboundMessageRecord,
  conversation: OutboundConversation,
  context: JobContext | undefined
): Promise<OutboundSendResult> {
  const account = conversation.channelAccount
  const provider = account.provider

  if (account.status === "disconnected") {
    throw new OutboundPermanentError("Kanal uzilgan. Sozlamalarda uni qayta ulang")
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
      // The job id is stable across retries and new for a manual resend, which must really send again.
      idempotencyKey: context ? `${message.id}:${context.jobId}` : message.id,
    }).catch((error: unknown) => {
      throw isFinalZernioError(error) ? new OutboundPermanentError(error.message, describeZernioRefusal(error)) : error
    })
    return {
      externalMessageId: result?.data?.messageId ?? message.id,
      timelineProvider: provider,
    }
  }

  if (provider === Provider.telegram) {
    if ((account.credentials as { accountType?: string } | null)?.accountType === "bot") {
      throw new OutboundPermanentError("Mijoz botga yozgan, bot orqali CRM'dan javob yuborib bo'lmaydi")
    }

    const MAX_TELEGRAM_MESSAGE_LENGTH = 4096
    const textToSend = message.text.length > MAX_TELEGRAM_MESSAGE_LENGTH
      ? message.text.slice(0, MAX_TELEGRAM_MESSAGE_LENGTH - 3) + '...'
      : message.text

    const result = await sendTelegramMessage(
      account.id,
      conversation.externalChatId,
      textToSend,
      message.id,
      message.mediaUrl ? { url: message.mediaUrl } : undefined
    ).catch((error: unknown) => {
      throw toTelegramSendError(error, context?.queuedAt ?? message.createdAt.getTime())
    })

    if (!result || !result.id) {
      // Unknown delivery state: do not retry (could duplicate), surface as failed.
      throw new OutboundPermanentError(noAnswerReason("Telegram"))
    }

    return {
      externalMessageId: result.externalMessageId?.toString() || result.id,
      timelineProvider: "telegram",
    }
  }

  if (provider === Provider.whatsapp) {
    const media =
      message.mediaUrl && message.mediaType
        ? { url: message.mediaUrl, mediaType: message.mediaType, fileName: fileNameFromUrl(message.mediaUrl) }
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
      ).catch((error: unknown) => {
        // The service may still be delivering it, so a retry could send the message twice.
        if (error instanceof Error && error.name === "TimeoutError") {
          throw new OutboundPermanentError(noAnswerReason("WhatsApp"))
        }
        throw error
      })
      externalMessageId = result.messageId
    } else {
      let client = await getWhatsAppClient(account.id)

      if (!client) {
        await createWhatsAppClient(account.id, job.workspaceId).catch(() => {})
        // Short wait: it blocks the whole queue, and longer outages are covered by the retries.
        client = await waitForWhatsAppClientConnected(account.id, 5000)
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
      throw new OutboundPermanentError(noAnswerReason("WhatsApp"))
    }

    return { externalMessageId, timelineProvider: "whatsapp" }
  }

  if (provider === Provider.httpsms) {
    if (!account.accessTokenEncrypted) {
      throw new OutboundPermanentError("httpSMS kaliti topilmadi. Sozlamalarda httpSMS'ni qayta ulang")
    }
    const apiKey = decryptOrRaw(account.accessTokenEncrypted)

    const creds = account.credentials as { phoneNumber?: string } | null
    const from = account.externalId || creds?.phoneNumber
    if (!from) {
      throw new OutboundPermanentError("httpSMS raqami topilmadi. Sozlamalarda httpSMS'ni qayta ulang")
    }

    const requestId = message.id
    const result = await sendHttpsmsMessage({
      apiKey,
      from,
      to: conversation.externalChatId,
      content: message.text,
      requestId,
    }).catch((error: unknown) => {
      const status = (error as { status?: number }).status ?? 0
      // The customer may already have the SMS: a repeat could deliver it twice.
      if (error instanceof Error && (error.name === "TimeoutError" || (status >= 200 && status < 300))) {
        throw new OutboundPermanentError(error.message, noAnswerReason("httpSMS"))
      }
      if (error instanceof Error && status >= 400 && status < 500 && status !== 408 && status !== 429) {
        throw new OutboundPermanentError(error.message, describeFailure(error))
      }
      throw error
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
      throw new OutboundPermanentError("Instagram kaliti topilmadi. Sozlamalarda Instagram'ni qayta ulang")
    }

    const accessToken = decryptOrRaw(account.accessTokenEncrypted)
    const recipientId = conversation.externalChatId

    const postInstagramMessage = (payload: Record<string, unknown>) =>
      fetch(`https://graph.facebook.com/v21.0/${igUserId}/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ recipient: { id: recipientId }, message: payload }),
        signal: AbortSignal.timeout(OUTBOUND_HTTP_TIMEOUT_MS),
      })

    const attachment =
      message.mediaUrl && message.mediaType
        ? buildMetaAttachmentPayload({ url: message.mediaUrl, mediaType: message.mediaType })
        : null
    const res = await postInstagramMessage(attachment ?? { text: message.text })

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}))
      const errMsg = (errBody as { error?: { message?: string } }).error?.message || "Instagram send failed"
      const error = Object.assign(new Error(errMsg), { status: res.status })
      if (res.status >= 400 && res.status < 500 && res.status !== 429) {
        throw new OutboundPermanentError(errMsg, describeFailure(error))
      }
      throw error
    }

    const resData = await res.json().catch(() => ({})) as { message_id?: string }
    if (attachment && message.text.trim()) {
      // The attachment request has no caption field, so the text follows it (best effort, as above:
      // an error here must not re-send the attachment).
      const textError = await postInstagramMessage({ text: message.text }).then(
        (textRes) => (textRes.ok ? null : new Error(`Instagram text send failed: ${textRes.status}`)),
        (error: unknown) => error
      )
      if (textError) {
        logger.warn({ err: textError, messageId: message.id }, "[outbound] instagram caption send failed")
      }
    }
    return {
      externalMessageId: resData.message_id ?? null,
      timelineProvider: "instagram",
    }
  }

  if (provider === Provider.tiktok) {
    if (message.mediaUrl) {
      throw new OutboundPermanentError("TikTok'ga fayl yuborib bo'lmaydi, faqat matn yuboring")
    }
    const businessId = account.externalId
    if (!account.accessTokenEncrypted || !businessId) {
      throw new OutboundPermanentError("TikTok kaliti topilmadi. Sozlamalarda TikTok'ni qayta ulang")
    }

    const { getTikTokAccessToken, isTikTokTokenRefused, sendTikTokMessage } = await import("./tiktok-client")
    const sendWithToken = async (accessToken: string | null) => {
      if (!accessToken) {
        throw new OutboundPermanentError("TikTok ruxsati tugagan. Sozlamalarda TikTok'ni qayta ulang")
      }
      try {
        return await sendTikTokMessage(accessToken, businessId, conversation.externalChatId, message.text)
      } catch (error) {
        // TikTok may still be delivering it, so a retry could send the message twice.
        if (error instanceof Error && error.name === "TimeoutError") {
          throw new OutboundPermanentError(noAnswerReason("TikTok"))
        }
        throw error
      }
    }
    const accessToken = await getTikTokAccessToken(account.id)
    const result = await sendWithToken(accessToken).catch(async (error: unknown) => {
      if (!isTikTokTokenRefused(error)) throw error
      // Revoked before its time: one refresh either repairs the connection or marks it as broken.
      return sendWithToken(await getTikTokAccessToken(account.id, accessToken))
    })

    return {
      externalMessageId: result?.message_id?.toString() ?? null,
      timelineProvider: "tiktok",
    }
  }

  throw new OutboundPermanentError(
    provider === Provider.facebook
      ? "Bu sahifa eski usulda ulangan, undan javob yuborib bo'lmaydi. Sozlamalarda Facebook'ni qayta ulang"
      : "Bu kanaldan xabar yuborib bo'lmaydi"
  )
}

async function markMessageSent(message: OutboundMessageRecord, externalMessageId: string | null): Promise<void> {
  try {
    await prisma.message.update({
      where: { id: message.id },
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
      { messageId: message.id, externalMessageId },
      "[outbound] externalMessageId already stored by echo/sync, reconciling as sent"
    )
    // That row is a second copy of this message and would stay in the chat as a duplicate bubble.
    const { count } = await prisma.message.deleteMany({
      where: {
        workspaceId: message.workspaceId,
        conversationId: message.conversationId,
        externalMessageId,
        direction: "out",
      },
    })
    await prisma.message.update({
      where: { id: message.id },
      data: { status: "sent", ...(count > 0 ? { externalMessageId } : {}) },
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
  await markMessageSent(message, result.externalMessageId)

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

async function markMessageFailed(
  job: OutboundMessageJob,
  messageId: string,
  conversationId: string,
  failureReason: string | null
) {
  // Conditional update: never downgrade a message that was concurrently marked sent.
  await prisma.message.updateMany({
    where: { id: messageId, workspaceId: job.workspaceId, status: "pending" },
    data: { status: "failed", failureReason },
  })
  void broadcastRealtime(job.workspaceId, {
    type: "message.sent",
    payload: {
      conversationId,
      messageId,
      status: "failed",
      failureReason,
    },
  }).catch((error: unknown) => {
    logger.warn({ err: error, messageId }, "[outbound] realtime broadcast failed")
  })
}

/** The worker died on the last attempt: without this the message would stay "pending" for good. */
async function settleAbandonedMessage(job: OutboundMessageJob): Promise<void> {
  const message = await loadOutboundMessage(job)
  if (message?.status !== "pending") return

  const marker = await readSentMarker(message.id)
  if (!marker) {
    await markMessageFailed(
      job,
      message.id,
      message.conversationId,
      "Yuborish paytida tizim uzilib qoldi. Qayta yuborishdan oldin xabar yetib bormaganini tekshiring"
    )
    return
  }
  // The provider had already taken it, so only the result is recorded.
  await finalizeSentMessage(job, message, message.conversation, {
    externalMessageId: marker.externalMessageId,
    timelineProvider: message.conversation.channelAccount.provider,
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
      if (context && (await hasOlderPendingMessage(message))) {
        const isFresh = Date.now() - message.createdAt.getTime() < OUTBOUND_ORDER_FRESH_MS
        throw new JobDeferredError(
          "older_message_pending",
          isFresh ? OUTBOUND_ORDER_FRESH_RECHECK_MS : OUTBOUND_ORDER_RECHECK_MS
        )
      }

      try {
        result = await sendViaProvider(job, message, conversation, context)
      } catch (err) {
        if (err instanceof JobDeferredError) throw err
        const retry = context && !context.isFinalAttempt ? context : null
        const permanent =
          err instanceof OutboundPermanentError ||
          (retry !== null &&
            retry.attempt >= OUTBOUND_MAX_UNCONFIRMED_ATTEMPTS &&
            !isKnownUndelivered(err))

        if (retry && !permanent) {
          // Keep the message pending; the queue retries with backoff.
          logger.warn(
            { job, err, attempt: retry.attempt, maxAttempts: retry.maxAttempts, provider },
            "[outbound] send failed, will retry"
          )
          throw err
        }

        logger.error({ job, err, provider, permanent }, "[outbound] send failed")
        await markMessageFailed(job, message.id, conversation.id, describeFailure(err))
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
