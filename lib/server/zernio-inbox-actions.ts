import type { ChannelAccount } from "@prisma/client"

import { getZernioChannelConfig } from "@/lib/server/zernio-inbox-config"
import {
  addMessageReaction,
  deleteInboxMessage,
  editInboxMessage,
  removeMessageReaction,
  sendInboxMessage,
  sendTypingIndicator,
  updateInboxConversationStatus,
  uploadMediaDirect,
  type ZernioAttachmentType,
  type ZernioConversationStatus,
  type ZernioSendMessageResponse,
  type ZernioUploadMediaResponse,
} from "@/lib/server/zernio-inbox-client"

type ZernioActionChannelAccount = Pick<
  ChannelAccount,
  "provider" | "externalId" | "accessTokenEncrypted" | "credentials"
>

function inferAttachmentType(mediaType: string | null): ZernioAttachmentType {
  if (!mediaType) return "file"
  if (mediaType.startsWith("image/")) return "image"
  if (mediaType.startsWith("video/")) return "video"
  if (mediaType.startsWith("audio/")) return "audio"
  return "file"
}

export function isZernioInboxAccount(account: ZernioActionChannelAccount): boolean {
  return getZernioChannelConfig(account) !== null
}

export async function sendZernioConversationMessage(input: {
  account: ZernioActionChannelAccount
  conversationId: string
  text: string
  mediaUrl: string | null
  mediaType: string | null
  replyTo?: string
  /** Bir xil kalit bilan takror yuborish mijozga ikkinchi xabarni jo'natmaydi. */
  idempotencyKey: string
}): Promise<ZernioSendMessageResponse | null> {
  const config = getZernioChannelConfig(input.account)
  if (!config) return null

  return sendInboxMessage(
    config.apiKey,
    input.conversationId,
    {
      accountId: config.accountId,
      message: input.text.trim() || undefined,
      attachmentUrl: input.mediaUrl ?? undefined,
      attachmentType: input.mediaUrl ? inferAttachmentType(input.mediaType) : undefined,
      replyTo: input.replyTo,
    },
    input.idempotencyKey
  )
}

export async function uploadZernioMediaFile(input: {
  account: ZernioActionChannelAccount
  file: Blob
  fileName?: string
  contentType?: string
}): Promise<ZernioUploadMediaResponse | null> {
  const config = getZernioChannelConfig(input.account)
  if (!config) return null

  return uploadMediaDirect(config.apiKey, input.file, {
    fileName: input.fileName,
    contentType: input.contentType,
  })
}

export async function setZernioConversationStatus(input: {
  account: ZernioActionChannelAccount
  conversationId: string
  status: ZernioConversationStatus
}): Promise<boolean> {
  const config = getZernioChannelConfig(input.account)
  if (!config) return false

  await updateInboxConversationStatus(config.apiKey, input.conversationId, {
    accountId: config.accountId,
    status: input.status,
  })
  return true
}

export async function sendZernioTyping(input: {
  account: ZernioActionChannelAccount
  conversationId: string
}): Promise<boolean> {
  const config = getZernioChannelConfig(input.account)
  if (!config) return false

  await sendTypingIndicator(config.apiKey, input.conversationId, config.accountId)
  return true
}

export async function editZernioMessage(input: {
  account: ZernioActionChannelAccount
  conversationId: string
  messageId: string
  text: string
}): Promise<boolean> {
  const config = getZernioChannelConfig(input.account)
  if (!config) return false

  await editInboxMessage(config.apiKey, input.conversationId, input.messageId, {
    accountId: config.accountId,
    text: input.text,
  })
  return true
}

export async function deleteZernioMessage(input: {
  account: ZernioActionChannelAccount
  conversationId: string
  messageId: string
}): Promise<boolean> {
  const config = getZernioChannelConfig(input.account)
  if (!config) return false

  await deleteInboxMessage(config.apiKey, input.conversationId, input.messageId, config.accountId)
  return true
}

export async function addZernioReaction(input: {
  account: ZernioActionChannelAccount
  conversationId: string
  messageId: string
  emoji: string
}): Promise<boolean> {
  const config = getZernioChannelConfig(input.account)
  if (!config) return false

  await addMessageReaction(config.apiKey, input.conversationId, input.messageId, {
    accountId: config.accountId,
    emoji: input.emoji,
  })
  return true
}

export async function removeZernioReaction(input: {
  account: ZernioActionChannelAccount
  conversationId: string
  messageId: string
}): Promise<boolean> {
  const config = getZernioChannelConfig(input.account)
  if (!config) return false

  await removeMessageReaction(config.apiKey, input.conversationId, input.messageId, config.accountId)
  return true
}
