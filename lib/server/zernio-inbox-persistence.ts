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

// `accountUsername` Zernio account egamizning username'i — mijoz nomi sifatida
// hech qachon ishlatmaymiz. `participantId` raw numerical ID (masalan 1788...),
// shuning uchun u ham UI display name uchun yaroqsiz — faqat oxirgi fallback.
function buildContactName(conversation: ZernioInboxConversation): string | null {
  const real = firstNonEmpty(conversation.participantName)
  if (real) return real
  return null
}

const PLACEHOLDER_NAME_PATTERNS: RegExp[] = [
  /^Instagram User(\s+.+)?$/i,
  /^Facebook User(\s+.+)?$/i,
  /^Telegram User(\s+.+)?$/i,
  /^Zernio\s/i,
  /^User\s+\d+$/i,
  /^\d{4,}$/, // raw numeric ids
]

function looksLikePlaceholderName(value: string | null | undefined): boolean {
  const trimmed = value?.trim()
  if (!trimmed) return true
  return PLACEHOLDER_NAME_PATTERNS.some((re) => re.test(trimmed))
}

/** Zernio docs bo'yicha conversation avatarining source-of-truth field'i. */
export function participantAvatarUrlFromConversation(
  conversation: ZernioInboxConversation
): string | null {
  return firstNonEmpty(conversation.participantPicture)
}

export async function ensureZernioContact(
  tx: TransactionClient,
  account: ZernioSyncChannelAccount,
  conversation: ZernioInboxConversation,
  leadSourceId: string
): Promise<string> {
  const avatarUrlResolved = participantAvatarUrlFromConversation(conversation)
  const realName = buildContactName(conversation)
  const realUsername = firstNonEmpty(conversation.participantName)

  const identityId = firstNonEmpty(conversation.participantId, conversation.id) ?? conversation.id
  const existingIdentity = await tx.contactIdentity.findUnique({
    where: {
      workspaceId_provider_externalId: {
        workspaceId: account.workspaceId,
        provider: account.provider,
        externalId: identityId,
      },
    },
    select: { contactId: true, username: true },
  })

  if (existingIdentity?.contactId) {
    // Backfill: Zernio yangi participantName/avatar qaytarsa,
    // eski "Instagram User" placeholder bilan yaratilgan contact'larni yangilaymiz.
    if (realName || avatarUrlResolved) {
      const existingContact = await tx.contact.findUnique({
        where: { id: existingIdentity.contactId },
        select: { name: true, avatarUrl: true },
      })

      const shouldUpdateName =
        realName && (!existingContact?.name || looksLikePlaceholderName(existingContact.name))
      const shouldUpdateAvatar =
        avatarUrlResolved && avatarUrlResolved !== existingContact?.avatarUrl

      if (shouldUpdateName || shouldUpdateAvatar) {
        await tx.contact.update({
          where: { id: existingIdentity.contactId },
          data: {
            ...(shouldUpdateName ? { name: realName } : {}),
            ...(shouldUpdateAvatar ? { avatarUrl: avatarUrlResolved } : {}),
          },
        })
      }
    }

    if (realUsername && looksLikePlaceholderName(existingIdentity.username)) {
      await tx.contactIdentity.update({
        where: {
          workspaceId_provider_externalId: {
            workspaceId: account.workspaceId,
            provider: account.provider,
            externalId: identityId,
          },
        },
        data: { username: realUsername },
      })
    }
    return existingIdentity.contactId
  }

  const contact = await tx.contact.create({
    data: {
      workspaceId: account.workspaceId,
      ownerId: account.userId ?? undefined,
      name: realName,
      avatarUrl: avatarUrlResolved ?? undefined,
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
      username: realUsername,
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

export interface SyncZernioMessageOutcome {
  /** True yangi kiruvchi xabar yozilgan bo‘lsa (read receipt KPI). */
  createdIncoming: boolean
  /** Yangi CRM Message yozilganda real-time uchun (kiruvchi yoki ketuvchi). */
  newRealtimeMessage?: {
    id: string
    direction: "in" | "out"
    text: string | null
    mediaUrl: string | null
    mediaType: string | null
    mediaGroupId: string | null
    createdAt: Date
    hasMedia: boolean
  }
}

export async function syncZernioMessage(
  tx: TransactionClient,
  account: ZernioSyncChannelAccount,
  conversationId: string,
  message: ZernioInboxMessage
): Promise<SyncZernioMessageOutcome> {
  const externalMessageId = message.id.trim()
  if (!externalMessageId) return { createdIncoming: false }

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
    return { createdIncoming: false }
  }

  try {
    const saved = await tx.message.create({
      data: {
        workspaceId: account.workspaceId,
        conversationId,
        externalMessageId,
        ...data,
      },
      select: {
        id: true,
        direction: true,
        text: true,
        mediaUrl: true,
        mediaType: true,
        mediaGroupId: true,
        createdAt: true,
      },
    })
    const directionUi: "in" | "out" = saved.direction === Direction.out ? "out" : "in"
    const hasMedia = Boolean(saved.mediaUrl || saved.mediaType || saved.mediaGroupId)
    return {
      createdIncoming: saved.direction === Direction.in,
      newRealtimeMessage: {
        id: saved.id,
        direction: directionUi,
        text: saved.text ?? null,
        mediaUrl: saved.mediaUrl ?? null,
        mediaType: saved.mediaType ?? null,
        mediaGroupId: saved.mediaGroupId ?? null,
        createdAt: saved.createdAt,
        hasMedia,
      },
    }
  } catch (error) {
    if (error instanceof PrismaClientKnownRequestError && error.code === "P2002") {
      return { createdIncoming: false }
    }
    throw error
  }
}
