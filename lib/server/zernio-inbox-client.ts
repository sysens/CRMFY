import { logger } from "@/lib/server/logger"
import type { JsonObject } from "@/lib/shared/json"

const ZERNIO_BASE_URL = "https://zernio.com/api/v1"

export type ZernioInboxPlatform =
  | "facebook"
  | "instagram"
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
  participantPicture?: string
  participantVerifiedType?: string
  lastMessage?: string
  lastMessageAt?: string
  updatedTime?: string
  status?: ZernioConversationStatus | string
  unreadCount?: number
  url?: string
  instagramProfile?: JsonObject
  /** Baʼzan FB Messenger ishtirokchisi rasmi shu yerda keladi. */
  facebookProfile?: JsonObject
}

export interface ZernioInboxAttachment {
  id?: string
  type?: ZernioAttachmentType | string
  url?: string
  filename?: string
  previewUrl?: string
}

export interface ZernioInboxMessage {
  id: string
  conversationId: string
  accountId: string
  platform: ZernioInboxPlatform | string
  message?: string
  senderId?: string
  senderName?: string
  senderVerifiedType?: string
  direction?: "incoming" | "outgoing" | string
  createdAt?: string
  attachments?: ZernioInboxAttachment[]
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

async function zernioInboxFetch<T>(
  apiKey: string,
  path: string,
  options?: RequestInit
): Promise<T> {
  const headers = new Headers(options?.headers)
  headers.set("Authorization", `Bearer ${apiKey}`)
  if (!(options?.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json")
  }

  const res = await fetch(`${ZERNIO_BASE_URL}${path}`, { ...options, headers })
  const bodyText = await res.text().catch(() => "")
  if (!res.ok) {
    logger.error({ status: res.status, body: bodyText, path }, "Zernio inbox API error")
    throw new Error(`Zernio inbox API error (${res.status}): ${bodyText || res.statusText}`)
  }

  return (bodyText ? JSON.parse(bodyText) : {}) as T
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
