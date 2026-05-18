import { logger } from "@/lib/server/logger"
import type { JsonObject } from "@/lib/shared/json"

const ZERNIO_BASE_URL = "https://zernio.com/api/v1"

export type ZernioInboxPlatform =
  | "facebook"
  | "instagram"
  | "tiktok"
  | "twitter"
  | "bluesky"
  | "reddit"
  | "telegram"
export type ZernioConversationStatus = "active" | "archived"
export type ZernioInboxSortOrder = "asc" | "desc"
export type ZernioAttachmentType = "image" | "video" | "audio" | "file"

export interface ZernioInboxConversation {
  id: string
  platform: ZernioInboxPlatform | string
  accountId: string
  accountUsername?: string
  participantId?: string
  participantName?: string
  participantUsername?: string | null
  participantPicture?: string | null
  participantVerifiedType?: string
  lastMessage?: string
  lastMessageAt?: string
  updatedTime?: string
  status?: ZernioConversationStatus | string
  unreadCount?: number
  url?: string
  instagramProfile?: JsonObject | null
}

export interface ZernioInboxAttachment {
  id?: string
  type?: ZernioAttachmentType | string
  url?: string
  filename?: string
  previewUrl?: string
  mediaUrl?: string
  downloadUrl?: string
  fileUrl?: string
  thumbnailUrl?: string
  mimeType?: string
  contentType?: string
  mediaType?: string
}

export interface ZernioInboxMessageSender {
  id?: string | null
  userId?: string | null
  name?: string | null
}

export interface ZernioInboxMessage {
  id: string
  conversationId: string
  accountId: string
  platform: ZernioInboxPlatform | string
  message?: string
  sender?: string | ZernioInboxMessageSender | null
  senderId?: string
  senderName?: string
  senderVerifiedType?: string
  direction?: "incoming" | "outgoing" | string
  createdAt?: string
  attachments?: ZernioInboxAttachment[]
  attachmentUrl?: string
  attachmentType?: ZernioAttachmentType | string
  mediaUrl?: string
  mediaType?: string
  previewUrl?: string
  fileUrl?: string
  downloadUrl?: string
  filename?: string
  fileName?: string
  mimeType?: string
  contentType?: string
  subject?: string
  isEdited?: boolean
  editedAt?: string
  isDeleted?: boolean
  deletedAt?: string
  deliveryStatus?: string
  sentAt?: string
  deliveryError?: { code?: number; title?: string; message?: string }
}

export interface ZernioSendMessageInput {
  accountId: string
  message?: string
  attachmentUrl?: string
  attachmentType?: ZernioAttachmentType
  quickReplies?: JsonObject[]
  buttons?: JsonObject[]
  template?: JsonObject
  interactive?: JsonObject
  replyMarkup?: JsonObject
  messagingType?: "RESPONSE" | "UPDATE" | "MESSAGE_TAG"
  messageTag?:
    | "CONFIRMED_EVENT_UPDATE"
    | "POST_PURCHASE_UPDATE"
    | "ACCOUNT_UPDATE"
    | "HUMAN_AGENT"
  replyTo?: string
}

export interface ZernioUploadMediaResponse {
  url: string
  filename: string
  contentType: string
  size: number
}

export interface ZernioSendMessageResponse {
  success: boolean
  data?: { messageId?: string; conversationId?: string; sentAt?: string }
}

const ZERNIO_MAX_RETRY_ATTEMPTS = 3
const ZERNIO_MAX_RETRY_WAIT_MS = 90_000

export class ZernioInboxRateLimitError extends Error {
  readonly status = 429
  readonly path: string
  readonly retryAfterMs: number | null

  constructor(path: string, retryAfterMs: number | null) {
    super("Zernio inbox API rate limit exceeded")
    this.name = "ZernioInboxRateLimitError"
    this.path = path
    this.retryAfterMs = retryAfterMs
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function parseRetryAfterMs(headerValue: string | null, body: string): number | null {
  // 1) Standard Retry-After (RFC 7231) seconds yoki HTTP-date
  if (headerValue) {
    const asNumber = Number.parseInt(headerValue, 10)
    if (Number.isFinite(asNumber) && asNumber >= 0) return asNumber * 1000
    const asDate = Date.parse(headerValue)
    if (!Number.isNaN(asDate)) {
      const diff = asDate - Date.now()
      return diff > 0 ? diff : 0
    }
  }
  // 2) Zernio body strukturasidan: { details: { retryAfterSeconds } } yoki regex
  try {
    const parsed = JSON.parse(body) as { details?: { retryAfterSeconds?: number } } | null
    const seconds = parsed?.details?.retryAfterSeconds
    if (typeof seconds === "number" && seconds >= 0) return seconds * 1000
  } catch {
    /* body JSON emas */
  }
  const match = body.match(/retry\s+after\s+(\d+)\s*seconds?/i)
  if (match && match[1]) {
    return Number.parseInt(match[1], 10) * 1000
  }
  return null
}

async function zernioInboxFetch<T>(
  apiKey: string,
  path: string,
  options?: RequestInit
): Promise<T> {
  // 429 javobida server bergan retryAfterSeconds asosida back off qilamiz.
  // Bu worker tomondagi external backoff bilan birga ishlaydi: bu yerda
  // bir-ikki marta dasturiy retry, undan keyin worker o'zicha sekinlashadi.
  let lastError: Error | null = null
  for (let attempt = 1; attempt <= ZERNIO_MAX_RETRY_ATTEMPTS; attempt += 1) {
    const headers = new Headers(options?.headers)
    headers.set("Authorization", `Bearer ${apiKey}`)
    if (!(options?.body instanceof FormData) && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json")
    }

    let res: Response
    try {
      res = await fetch(`${ZERNIO_BASE_URL}${path}`, { ...options, headers })
    } catch (networkError) {
      // Network/DNS xatosi — kichik backoff bilan qayta urinamiz
      lastError = networkError instanceof Error ? networkError : new Error("Zernio inbox network error")
      if (attempt < ZERNIO_MAX_RETRY_ATTEMPTS) {
        await delay(Math.min(1000 * 2 ** (attempt - 1), 5000))
        continue
      }
      throw lastError
    }

    const bodyText = await res.text().catch(() => "")

    if (res.status === 429) {
      const retryMs = parseRetryAfterMs(res.headers.get("retry-after"), bodyText) ?? 5000
      if (attempt >= ZERNIO_MAX_RETRY_ATTEMPTS) {
        logger.warn(
          { status: 429, path, attempt, retryMs },
          "Zernio rate limit exhausted — handing off to sync backoff"
        )
        throw new ZernioInboxRateLimitError(path, retryMs)
      }

      const waitMs = Math.min(retryMs + 200, ZERNIO_MAX_RETRY_WAIT_MS) // 200ms jitter
      logger.warn(
        { status: 429, path, attempt, waitMs },
        "Zernio rate limit hit — backing off and retrying"
      )
      await delay(waitMs)
      continue
    }

    if (!res.ok) {
      logger.error({ status: res.status, body: bodyText, path }, "Zernio inbox API error")
      throw new Error(`Zernio inbox API error (${res.status}): ${bodyText || res.statusText}`)
    }

    return (bodyText ? JSON.parse(bodyText) : {}) as T
  }

  throw lastError ?? new Error("Zernio inbox API error: exhausted retries")
}

function appendQuery(path: string, query: Record<string, string | number | boolean | undefined>): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) params.set(key, String(value))
  }
  const queryString = params.toString()
  return queryString ? `${path}?${queryString}` : path
}

export async function listInboxConversations(
  apiKey: string,
  query: {
    profileId?: string
    platform?: ZernioInboxPlatform
    status?: ZernioConversationStatus
    sortOrder?: ZernioInboxSortOrder
    limit?: number
    cursor?: string
    accountId?: string
  } = {}
) {
  return zernioInboxFetch<{
    data: ZernioInboxConversation[]
    pagination?: { hasMore?: boolean; nextCursor?: string }
  }>(apiKey, appendQuery("/inbox/conversations", query))
}

export async function listInboxConversationMessages(
  apiKey: string,
  conversationId: string,
  query: {
    accountId: string
    limit?: number
    cursor?: string
    sortOrder?: ZernioInboxSortOrder
  }
) {
  return zernioInboxFetch<{
    messages: ZernioInboxMessage[]
    pagination?: { hasMore?: boolean; nextCursor?: string }
  }>(
    apiKey,
    appendQuery(`/inbox/conversations/${encodeURIComponent(conversationId)}/messages`, query)
  )
}

export async function getInboxConversation(
  apiKey: string,
  conversationId: string,
  accountId: string
) {
  return zernioInboxFetch<{ data: ZernioInboxConversation }>(
    apiKey,
    appendQuery(`/inbox/conversations/${encodeURIComponent(conversationId)}`, { accountId })
  )
}

export async function createInboxConversation(
  apiKey: string,
  body: {
    accountId: string
    participantId?: string
    participantUsername?: string
    message?: string
    skipDmCheck?: boolean
  }
) {
  return zernioInboxFetch<{
    success: boolean
    data?: { messageId?: string; conversationId?: string; participantId?: string }
  }>(apiKey, "/inbox/conversations", {
    method: "POST",
    body: JSON.stringify(body),
  })
}

export async function sendInboxMessage(
  apiKey: string,
  conversationId: string,
  body: ZernioSendMessageInput
) {
  return zernioInboxFetch<ZernioSendMessageResponse>(apiKey, `/inbox/conversations/${encodeURIComponent(conversationId)}/messages`, {
    method: "POST",
    body: JSON.stringify(body),
  })
}

export async function uploadMediaDirect(
  apiKey: string,
  file: Blob,
  input?: { fileName?: string; contentType?: string }
): Promise<ZernioUploadMediaResponse> {
  const formData = new FormData()
  formData.set("file", file, input?.fileName)
  if (input?.contentType) formData.set("contentType", input.contentType)

  return zernioInboxFetch<ZernioUploadMediaResponse>(apiKey, "/media/upload-direct", {
    method: "POST",
    body: formData,
  })
}

export async function sendTypingIndicator(
  apiKey: string,
  conversationId: string,
  accountId: string
) {
  return zernioInboxFetch<{ success: boolean }>(
    apiKey,
    `/inbox/conversations/${encodeURIComponent(conversationId)}/typing`,
    { method: "POST", body: JSON.stringify({ accountId }) }
  )
}

export async function updateInboxConversationStatus(
  apiKey: string,
  conversationId: string,
  body: { accountId: string; status: ZernioConversationStatus }
) {
  return zernioInboxFetch<{ success: boolean }>(
    apiKey,
    `/inbox/conversations/${encodeURIComponent(conversationId)}`,
    { method: "PUT", body: JSON.stringify(body) }
  )
}

export async function editInboxMessage(
  apiKey: string,
  conversationId: string,
  messageId: string,
  body: { accountId: string; text?: string; replyMarkup?: JsonObject }
) {
  return zernioInboxFetch<{ success: boolean }>(
    apiKey,
    `/inbox/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}`,
    { method: "PATCH", body: JSON.stringify(body) }
  )
}

export async function addMessageReaction(
  apiKey: string,
  conversationId: string,
  messageId: string,
  body: { accountId: string; emoji: string }
) {
  return zernioInboxFetch<{ success: boolean }>(
    apiKey,
    `/inbox/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/reactions`,
    { method: "POST", body: JSON.stringify(body) }
  )
}

export async function deleteInboxMessage(
  apiKey: string,
  conversationId: string,
  messageId: string,
  accountId: string
) {
  return zernioInboxFetch<{ success: boolean }>(
    apiKey,
    appendQuery(
      `/inbox/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}`,
      { accountId }
    ),
    { method: "DELETE" }
  )
}

export async function removeMessageReaction(
  apiKey: string,
  conversationId: string,
  messageId: string,
  accountId: string
) {
  return zernioInboxFetch<{ success: boolean }>(
    apiKey,
    appendQuery(
      `/inbox/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/reactions`,
      { accountId }
    ),
    { method: "DELETE" }
  )
}
