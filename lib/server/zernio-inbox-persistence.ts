import type { ChannelAccount } from "@prisma/client"

import type { TransactionClient } from "@/lib/server/db/transaction-client"
import {
  type ZernioInboxAttachment,
  type ZernioInboxConversation,
  type ZernioInboxMessage,
} from "@/lib/server/zernio-inbox-client"
import { Direction, MessageStatus, Provider } from "@/lib/shared/prisma-enums"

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

function normalizedPathLike(value: string | null | undefined): string {
  const trimmed = value?.trim()
  if (!trimmed) return ""

  try {
    return new URL(trimmed, "https://crmfy.local").pathname.toLowerCase()
  } catch {
    return trimmed.split(/[?#]/, 1)[0]?.toLowerCase() ?? ""
  }
}

function inferSemanticTypeFromFilename(value: string | null | undefined): string | null {
  const raw = value?.trim().toLowerCase() ?? ""
  const path = normalizedPathLike(value)
  const candidate = `${path} ${raw}`
  if (!candidate.trim()) return null

  if (/\.(jpe?g|png|gif|webp|heic)(?:$|[?#&=\s])/i.test(candidate)) return "image"
  if (/\.(mp4|mov|webm|m4v|avi)(?:$|[?#&=\s])/i.test(candidate)) return "video"
  if (/\.(mp3|m4a|ogg|wav|aac)(?:$|[?#&=\s])/i.test(candidate)) return "audio"
  return null
}

function isSocialMediaPermalink(value: string | null | undefined): boolean {
  const trimmed = value?.trim()
  if (!trimmed) return false

  try {
    const parsedUrl = new URL(trimmed)
    const host = parsedUrl.hostname.toLowerCase()
    const path = parsedUrl.pathname.toLowerCase()
    const isInstagramHost = /(^|\.)instagram\.com$/.test(host)
    const isFacebookHost = /(^|\.)facebook\.com$/.test(host)

    if (isInstagramHost) {
      return /^\/(p|reel|reels|tv)\//.test(path)
    }

    if (isFacebookHost) {
      return /^\/(share|watch|reel|reels|video|videos)\//.test(path)
    }

    return false
  } catch {
    return false
  }
}

function attachmentSemanticType(attachment: ZernioInboxAttachment | null): string | null {
  const explicitType = firstNonEmpty(
    attachment?.contentType,
    attachment?.mimeType,
    attachment?.mediaType
  )?.toLowerCase()
  const inferredType =
    inferSemanticTypeFromFilename(attachment?.filename) ??
    inferSemanticTypeFromFilename(attachmentMediaUrl(attachment))
  const providerType = firstNonEmpty(
    attachment?.type
  )?.toLowerCase() ?? null

  if (!explicitType || explicitType === "application/octet-stream") {
    return inferredType ?? providerType
  }

  if (providerType === "file" || providerType === "attachment" || providerType === "media") {
    return inferredType ?? explicitType
  }

  return firstNonEmpty(explicitType, inferredType, providerType)?.toLowerCase() ?? null
}

function attachmentMediaUrl(attachment: ZernioInboxAttachment | null): string | null {
  const directMediaUrl = firstNonEmpty(
    attachment?.mediaUrl,
    attachment?.downloadUrl,
    attachment?.fileUrl
  )
  if (directMediaUrl) return directMediaUrl

  const fallbackUrl = firstNonEmpty(
    attachment?.url,
    attachment?.previewUrl,
    attachment?.thumbnailUrl
  )

  return isSocialMediaPermalink(fallbackUrl) ? null : fallbackUrl
}

function attachmentMimeType(attachment: ZernioInboxAttachment | null): string | null {
  const type = attachmentSemanticType(attachment)
  if (!type) return null
  if (type.includes("/")) return type
  if (type === "image") return "image/jpeg"
  if (type === "video") return "video/mp4"
  if (type === "audio") return "audio/mpeg"
  return "application/octet-stream"
}

function attachmentPlaceholder(attachment: ZernioInboxAttachment | null): string {
  const type = attachmentSemanticType(attachment)
  if (!type) return "[Media]"
  if (type === "image") return "[Image]"
  if (type === "video") return "[Video]"
  if (type === "audio") return "[Audio]"
  if (type.startsWith("image/")) return "[Image]"
  if (type.startsWith("video/")) return "[Video]"
  if (type.startsWith("audio/")) return "[Audio]"
  return "[File]"
}

function topLevelMessageAttachment(message: ZernioInboxMessage): ZernioInboxAttachment | null {
  const url = firstNonEmpty(
    message.mediaUrl,
    message.downloadUrl,
    message.fileUrl,
    message.attachmentUrl,
    message.previewUrl
  )
  const type = firstNonEmpty(
    message.attachmentType,
    message.contentType,
    message.mimeType,
    message.mediaType
  )

  if (!url && !type) return null

  return {
    url: url ?? undefined,
    type: type ?? undefined,
    contentType: message.contentType,
    mimeType: message.mimeType,
    mediaType: message.mediaType,
    filename: message.filename ?? message.fileName,
    previewUrl: message.previewUrl,
    fileUrl: message.fileUrl,
    downloadUrl: message.downloadUrl,
  }
}

export interface ZernioMessageContent {
  text: string
  mediaUrl: string | null
  mediaType: string | null
}

export function zernioMessageContentFromMessage(message: ZernioInboxMessage): ZernioMessageContent {
  const firstAttachment =
    message.attachments?.find((item) => attachmentMediaUrl(item) || attachmentSemanticType(item)) ??
    topLevelMessageAttachment(message)
  const mediaUrl = attachmentMediaUrl(firstAttachment)

  return {
    text:
      firstNonEmpty(message.message, message.subject) ??
      (firstAttachment ? attachmentPlaceholder(firstAttachment) : ""),
    mediaUrl,
    mediaType: attachmentMimeType(firstAttachment),
  }
}

const PLACEHOLDER_NAME_PATTERNS: RegExp[] = [
  /^Instagram User(\s+.+)?$/i,
  /^Instagram #[A-Za-z0-9_-]+$/i,
  /^Facebook User(\s+.+)?$/i,
  /^Facebook #[A-Za-z0-9_-]+$/i,
  /^Telegram User(\s+.+)?$/i,
  /^Zernio\s/i,
  /^User\s+\d+$/i,
  /^(me|other|self|user)$/i,
  /^\d{4,}$/, // raw numeric ids
]

function looksLikePlaceholderName(value: string | null | undefined): boolean {
  const trimmed = value?.trim()
  if (!trimmed) return true
  return PLACEHOLDER_NAME_PATTERNS.some((re) => re.test(trimmed))
}

export function isZernioPlaceholderName(value: string | null | undefined): boolean {
  return looksLikePlaceholderName(value)
}

export function participantUsernameFromConversation(conversation: ZernioInboxConversation): string | null {
  const username = firstNonEmpty(conversation.participantUsername)

  return looksLikePlaceholderName(username) ? null : username
}

export function participantDisplayNameFromConversation(conversation: ZernioInboxConversation): string | null {
  const name = firstNonEmpty(conversation.participantName)

  return looksLikePlaceholderName(name) ? null : name
}

export function hasUsableZernioParticipantIdentity(
  conversation: ZernioInboxConversation
): boolean {
  return Boolean(
    participantDisplayNameFromConversation(conversation) ||
      participantUsernameFromConversation(conversation)
  )
}

function providerFallbackName(provider: Provider, conversation: ZernioInboxConversation): string {
  const identifier = firstNonEmpty(conversation.participantId, conversation.id)
  const suffix = identifier ? ` #${identifier.slice(-6)}` : ""

  if (provider === Provider.instagram) return `Instagram${suffix}`
  if (provider === Provider.facebook) return `Facebook${suffix}`
  if (provider === Provider.tiktok) return `TikTok${suffix}`
  return `Zernio${suffix}`
}

// `accountUsername` Zernio account egamizning username'i — mijoz nomi sifatida
// hech qachon ishlatmaymiz. Mijoz username'i bo'lmasa unikal fallback beramiz.
export function zernioContactNameFromConversation(
  provider: Provider,
  conversation: ZernioInboxConversation
): string {
  return (
    participantDisplayNameFromConversation(conversation) ??
    participantUsernameFromConversation(conversation) ??
    providerFallbackName(provider, conversation)
  )
}

/** Zernio docs bo'yicha conversation avatarining source-of-truth field'i. */
export function participantAvatarUrlFromConversation(
  conversation: ZernioInboxConversation
): string | null {
  return firstNonEmpty(conversation.participantPicture)
}

function zernioSenderNameFromMessage(message: ZernioInboxMessage): string | null {
  const senderName = firstNonEmpty(message.senderName)
  if (senderName) return senderName

  const sender = message.sender
  if (typeof sender === "string") return firstNonEmpty(sender)

  return firstNonEmpty(sender?.name)
}

export function zernioConversationWithSenderNameFallback(
  conversation: ZernioInboxConversation,
  messages: ZernioInboxMessage[]
): ZernioInboxConversation {
  if (hasUsableZernioParticipantIdentity(conversation)) return conversation

  for (const message of messages) {
    if (message.direction !== "incoming") continue

    const senderName = zernioSenderNameFromMessage(message)
    if (!senderName) continue

    const candidate = {
      ...conversation,
      participantId: conversation.participantId ?? message.senderId,
      participantName: senderName,
    } satisfies ZernioInboxConversation

    if (participantDisplayNameFromConversation(candidate)) {
      return candidate
    }
  }

  return conversation
}

export async function ensureZernioContact(
  tx: TransactionClient,
  account: ZernioSyncChannelAccount,
  conversation: ZernioInboxConversation,
  leadSourceId: string
): Promise<string> {
  const avatarUrlResolved = participantAvatarUrlFromConversation(conversation)
  const contactName = zernioContactNameFromConversation(account.provider, conversation)
  const realUsername = participantUsernameFromConversation(conversation)

  const identityId = firstNonEmpty(conversation.participantId, conversation.id) ?? conversation.id

  // Bir workspace'dagi ikki xil kanal (yoki parallel sync) bir xil mijoz uchun
  // bir vaqtda contact yaratmasligi uchun: tx-darajasidagi advisory lock, so'ng
  // qayta tekshiruv. (P2002 tx ichida ushlanmaydi — tx abort bo'lardi.)
  const identityLockKey = `${account.workspaceId}|${account.provider}|${identityId}`
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${identityLockKey}::text))`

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
    if (contactName || avatarUrlResolved) {
      const existingContact = await tx.contact.findUnique({
        where: { id: existingIdentity.contactId },
        select: { name: true, avatarUrl: true },
      })

      const shouldUpdateName =
        contactName && (!existingContact?.name || looksLikePlaceholderName(existingContact.name))
      const shouldUpdateAvatar =
        avatarUrlResolved && avatarUrlResolved !== existingContact?.avatarUrl

      if (shouldUpdateName || shouldUpdateAvatar) {
        await tx.contact.update({
          where: { id: existingIdentity.contactId },
          data: {
            ...(shouldUpdateName ? { name: contactName } : {}),
            ...(shouldUpdateAvatar ? { avatarUrl: avatarUrlResolved } : {}),
          },
        })
      }
    }

    if (
      (realUsername && existingIdentity.username !== realUsername) ||
      (!realUsername && existingIdentity.username && looksLikePlaceholderName(existingIdentity.username))
    ) {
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
      name: contactName,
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
      ...(realUsername ? { username: realUsername } : {}),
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

  const { text, mediaUrl, mediaType } = zernioMessageContentFromMessage(message)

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
    mediaType,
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

  // Interaktiv tranzaksiya ichida P2002 ni ushlab bo'lmaydi: Postgres xatodan
  // keyin tx'ni abort qiladi va keyingi har bir so'rov 25P02 bilan yiqiladi.
  // Shuning uchun `INSERT ... ON CONFLICT DO NOTHING` (createMany skipDuplicates)
  // ishlatamiz: parallel sync allaqachon yozgan bo'lsa count = 0 bo'ladi.
  const inserted = await tx.message.createMany({
    data: [
      {
        workspaceId: account.workspaceId,
        conversationId,
        externalMessageId,
        ...data,
      },
    ],
    skipDuplicates: true,
  })
  if (inserted.count === 0) {
    return { createdIncoming: false }
  }

  const saved = await tx.message.findUnique({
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
      mediaGroupId: true,
      createdAt: true,
    },
  })
  if (!saved) {
    return { createdIncoming: false }
  }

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
}
