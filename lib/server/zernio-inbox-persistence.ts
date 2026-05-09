import { PrismaClientKnownRequestError } from "@prisma/client/runtime/library"
import type { ChannelAccount } from "@prisma/client"

import type { TransactionClient } from "@/lib/server/db/transaction-client"
import {
  type ZernioInboxAttachment,
  type ZernioInboxConversation,
  type ZernioInboxMessage,
} from "@/lib/server/zernio-inbox-client"
import { Direction, MessageStatus } from "@/lib/shared/prisma-enums"

export type ZernioSyncChannelAccount = Pick<
  ChannelAccount,
  | "id"
  | "workspaceId"
  | "userId"
  | "provider"
  | "externalId"
  | "accessTokenEncrypted"
  | "credentials"
>

function firstNonEmpty(...values: Array<string | null | undefined>): string | null {
  for (const value of values) {
    const trimmed = value?.trim()
    if (trimmed) return trimmed
  }
  return null
}

function zernioDate(value: string | null | undefined): Date {
  if (!value) return new Date()
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed
}

function isSameOptionalDate(left: Date | null, right: Date | null): boolean {
  if (left === null || right === null) return left === right
  return left.getTime() === right.getTime()
}

function attachmentMimeType(attachment: ZernioInboxAttachment | null): string | null {
  if (!attachment?.type) return null
  const type = attachment.type.toLowerCase()
  if (type.includes("/")) return type
  if (type === "image") return "image/jpeg"
  if (type === "video") return "video/mp4"
  if (type === "audio") return "audio/mpeg"
  return "application/octet-stream"
}

function attachmentPlaceholder(attachment: ZernioInboxAttachment | null): string {
  if (!attachment?.type) return "[Media]"
  const type = attachment.type.toLowerCase()
  if (type === "image") return "[Image]"
  if (type === "video") return "[Video]"
  if (type === "audio") return "[Audio]"
  return "[File]"
}

function buildContactName(conversation: ZernioInboxConversation): string {
  return (
    firstNonEmpty(
      conversation.participantName,
      conversation.participantId,
      conversation.accountUsername
    ) ?? `Zernio ${conversation.id}`
  )
}

export async function ensureZernioContact(
  tx: TransactionClient,
  account: ZernioSyncChannelAccount,
  conversation: ZernioInboxConversation,
  leadSourceId: string
): Promise<string> {
  const identityId = firstNonEmpty(conversation.participantId, conversation.id) ?? conversation.id
  const existingIdentity = await tx.contactIdentity.findUnique({
    where: {
      workspaceId_provider_externalId: {
        workspaceId: account.workspaceId,
        provider: account.provider,
        externalId: identityId,
      },
    },
    select: { contactId: true },
  })
  if (existingIdentity?.contactId) {
    if (conversation.participantPicture) {
      await tx.contact.updateMany({
        where: {
          id: existingIdentity.contactId,
          workspaceId: account.workspaceId,
          avatarUrl: null,
        },
        data: { avatarUrl: conversation.participantPicture },
      })
    }
    return existingIdentity.contactId
  }

  const contact = await tx.contact.create({
    data: {
      workspaceId: account.workspaceId,
      ownerId: account.userId ?? undefined,
      name: buildContactName(conversation),
      avatarUrl: conversation.participantPicture,
      leadSourceId,
    },
    select: { id: true },
  })

  await tx.contactIdentity.create({
    data: {
      workspaceId: account.workspaceId,
      contactId: contact.id,
      provider: account.provider,
      externalId: identityId,
      username: conversation.participantName,
    },
  })

  return contact.id
}

export async function upsertZernioConversation(
  tx: TransactionClient,
  account: ZernioSyncChannelAccount,
  conversation: ZernioInboxConversation,
  contactId: string
) {
  const messageAt = zernioDate(conversation.updatedTime ?? conversation.lastMessageAt)
  const archivedAt = conversation.status === "archived" ? messageAt : null
  return tx.conversation.upsert({
    where: {
      workspaceId_channelAccountId_externalChatId: {
        workspaceId: account.workspaceId,
        channelAccountId: account.id,
        externalChatId: conversation.id,
      },
    },
    update: {
      contactId,
      lastMessageAt: messageAt,
      unreadCount: conversation.unreadCount ?? 0,
      archivedAt,
      deletedAt: null,
    },
    create: {
      workspaceId: account.workspaceId,
      channelAccountId: account.id,
      externalChatId: conversation.id,
      contactId,
      lastMessageAt: messageAt,
      unreadCount: conversation.unreadCount ?? 0,
      archivedAt,
      deletedAt: null,
    },
    select: { id: true },
  })
}

export async function syncZernioMessage(
  tx: TransactionClient,
  account: ZernioSyncChannelAccount,
  conversationId: string,
  message: ZernioInboxMessage
): Promise<boolean> {
  const externalMessageId = message.id.trim()
  if (!externalMessageId) return false

  const firstAttachment = message.attachments?.find((item) => item.url || item.previewUrl) ?? null
  const mediaUrl = firstNonEmpty(firstAttachment?.url, firstAttachment?.previewUrl)
  const text =
    firstNonEmpty(message.message, message.subject) ??
    (mediaUrl ? attachmentPlaceholder(firstAttachment) : "")

  const existing = await tx.message.findUnique({
    where: {
      workspaceId_conversationId_externalMessageId: {
        workspaceId: account.workspaceId,
        conversationId,
        externalMessageId,
      },
    },
    select: {
      id: true,
      direction: true,
      text: true,
      mediaUrl: true,
      mediaType: true,
      status: true,
      createdAt: true,
      deletedAt: true,
    },
  })

  const data = {
    direction: message.direction === "outgoing" ? Direction.out : Direction.in,
    text,
    mediaUrl,
    mediaType: attachmentMimeType(firstAttachment),
    status: MessageStatus.sent,
    createdAt: zernioDate(message.createdAt ?? message.sentAt),
    deletedAt: message.isDeleted ? zernioDate(message.deletedAt) : null,
  }

  if (existing) {
    const hasChanges =
      existing.direction !== data.direction ||
      existing.text !== data.text ||
      existing.mediaUrl !== data.mediaUrl ||
      existing.mediaType !== data.mediaType ||
      existing.status !== data.status ||
      !isSameOptionalDate(existing.createdAt, data.createdAt) ||
      !isSameOptionalDate(existing.deletedAt, data.deletedAt)

    if (hasChanges) {
      await tx.message.update({ where: { id: existing.id }, data })
    }
    return false
  }

  try {
    await tx.message.create({
      data: {
        workspaceId: account.workspaceId,
        conversationId,
        externalMessageId,
        ...data,
      },
    })
    return data.direction === Direction.in
  } catch (error) {
    if (error instanceof PrismaClientKnownRequestError && error.code === "P2002") {
      return false
    }
    throw error
  }
}
