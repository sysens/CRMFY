import type { ChannelAccount } from "@prisma/client"

import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { findLinkedContactId } from "@/lib/server/services/contact/contact.repository"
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

/** `attachments` ichida CRM ko'rsatadigan fayl o'rni; topilmasa -1. */
export function zernioPrimaryAttachmentIndex(message: ZernioInboxMessage): number {
  return (
    message.attachments?.findIndex((item) => attachmentMediaUrl(item) || attachmentSemanticType(item)) ?? -1
  )
}

/** CRM'da bitta xabar bo'ladigan qism: Zernio xabarining o'zi yoki uning qo'shimcha fayli. */
export interface ZernioMessagePart extends ZernioInboxMessage {
  mediaGroupId?: string
  /** Faqat qo'shimcha faylda: u Zernio'dagi qaysi xabarning nechanchi fayli. */
  attachmentSource?: { messageId: string; index: number }
}

/**
 * CRM xabari bitta fayl saqlaydi, Zernio xabarida esa bir nechta fayl bo'lishi mumkin: birinchisi xabarning
 * o'zida qoladi, qolganlari umumiy `mediaGroupId` bilan alohida xabarlar (albom) bo'ladi.
 */
export function splitZernioMessageAttachments(message: ZernioInboxMessage): ZernioMessagePart[] {
  const primaryIndex = zernioPrimaryAttachmentIndex(message)
  const extras = (message.attachments ?? []).flatMap((attachment, index) =>
    primaryIndex >= 0 && index > primaryIndex && attachment.type !== "fallback" && attachmentMediaUrl(attachment)
      ? [{ attachment, index }]
      : []
  )
  if (extras.length === 0) return [message]

  return [
    { ...message, mediaGroupId: message.id },
    ...extras.map(({ attachment, index }) => ({
      ...message,
      id: `${message.id}#${index}`,
      message: undefined,
      subject: undefined,
      attachments: [attachment],
      mediaGroupId: message.id,
      attachmentSource: { messageId: message.id, index },
    })),
  ]
}

export interface ZernioMessageContent {
  text: string
  mediaUrl: string | null
  mediaType: string | null
}

export function zernioMessageContentFromMessage(message: ZernioInboxMessage): ZernioMessageContent {
  const firstAttachment =
    message.attachments?.[zernioPrimaryAttachmentIndex(message)] ?? topLevelMessageAttachment(message)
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
  const linkedContactId = await findLinkedContactId(
    { workspaceId: account.workspaceId, channelAccountId: account.id, externalChatId: conversation.id },
    tx
  )
  const knownContactId = linkedContactId ?? existingIdentity?.contactId

  if (knownContactId) {
    // Backfill: Zernio yangi participantName/avatar qaytarsa,
    // eski "Instagram User" placeholder bilan yaratilgan contact'larni yangilaymiz.
    if (contactName || avatarUrlResolved) {
      const existingContact = await tx.contact.findUnique({
        where: { id: knownContactId },
        select: { name: true, avatarUrl: true },
      })

      const shouldUpdateName =
        contactName && (!existingContact?.name || looksLikePlaceholderName(existingContact.name))
      const shouldUpdateAvatar =
        avatarUrlResolved && avatarUrlResolved !== existingContact?.avatarUrl

      if (shouldUpdateName || shouldUpdateAvatar) {
        await tx.contact.update({
          where: { id: knownContactId },
          data: {
            ...(shouldUpdateName ? { name: contactName } : {}),
            ...(shouldUpdateAvatar ? { avatarUrl: avatarUrlResolved } : {}),
          },
        })
      }
    }

    if (
      existingIdentity &&
      ((realUsername && existingIdentity.username !== realUsername) ||
        (!realUsername && existingIdentity.username && looksLikePlaceholderName(existingIdentity.username)))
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
    return knownContactId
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
    // unreadCount yangilanmaydi: Zernio soni CRM'da o'qilganini bilmaydi, uni sync faqat oshiradi.
    // deletedAt ham: o'chirilgan chatni har qanday o'zgarish emas, faqat yangi xabar qaytaradi.
    update: {
      contactId,
      lastMessageAt: messageAt,
      archivedAt,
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
    select: { id: true, deletedAt: true },
  })
}

export interface SyncZernioMessageOutcome {
  /** True yangi kiruvchi xabar yozilgan bo‘lsa (read receipt KPI). */
  createdIncoming: boolean
  /** Albomning ikkinchi va keyingi fayli: avtomatlashtirish xabar uchun bir marta ishga tushadi. */
  isExtraAttachment?: boolean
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
  /** Saqlangan xabar o'chirilgan, tahrirlangan yoki o'qilganda (o'chirilgan albomda bir nechta ID). */
  changedMessage?: { ids: string[]; deleted: boolean; editedText?: string; read: boolean }
}

/** O'z storage'imizdagi fayl: havolasi muddatsiz, uni almashtirish yoki qayta ko'chirish kerak emas. */
export function isOwnStorageUrl(workspaceId: string, url: string): boolean {
  return url.includes(`${workspaceId}/`)
}

// shortcut: "delivered" holati saqlanmaydi, chunki MessageStatus enum'ida yo'q; kerak bo'lsa enum'ga qo'shing.
function zernioMessageStatus(message: ZernioInboxMessage, current: MessageStatus | undefined): MessageStatus {
  const isRead =
    message.direction === "outgoing" &&
    (Boolean(message.readAt) || message.deliveryStatus === "read" || message.deliveryStatus === "played")
  if (isRead) return MessageStatus.read
  // Zernio javobidagi eskiroq holat CRM'dagi "o'qildi" yoki "xato" belgisini o'chirib yubormaydi.
  return !current || current === MessageStatus.pending ? MessageStatus.sent : current
}

export async function syncZernioMessage(
  tx: TransactionClient,
  account: ZernioSyncChannelAccount,
  conversationId: string,
  message: ZernioMessagePart,
  /** Faylning o'z storage'imizdagi nusxasi (Zernio havolasi vaqtinchalik). */
  copiedMediaUrl?: string
): Promise<SyncZernioMessageOutcome> {
  const externalMessageId = message.id.trim()
  if (!externalMessageId) return { createdIncoming: false }

  const { text, mediaUrl, mediaType } = zernioMessageContentFromMessage(message)
  const createdAt = zernioDate(message.createdAt ?? message.sentAt)
  if (message.attachmentSource) {
    // Inbox xabarlarni vaqti bo'yicha tartiblaydi, albom fayllari yuborilgan tartibda tursin.
    createdAt.setMilliseconds(createdAt.getMilliseconds() + message.attachmentSource.index)
  }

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
      mediaGroupId: true,
      status: true,
      createdAt: true,
      deletedAt: true,
    },
  })
  // Albom qismlari saqlanmagan davrda CRM'da o'chirilgan xabarning fayllari endi chatda paydo bo'lib qolmasin.
  const source =
    !existing && message.attachmentSource
      ? await tx.message.findUnique({
          where: {
            workspaceId_conversationId_externalMessageId: {
              workspaceId: account.workspaceId,
              conversationId,
              externalMessageId: message.attachmentSource.messageId,
            },
          },
          select: { deletedAt: true },
        })
      : null

  const data = {
    direction: message.direction === "outgoing" ? Direction.out : Direction.in,
    // Albom matni birinchi faylda turadi, qolganlarida "[Image]" takrorlanmasin.
    text: message.attachmentSource ? "" : text,
    mediaUrl: copiedMediaUrl ?? mediaUrl,
    mediaType,
    mediaGroupId: message.mediaGroupId ?? existing?.mediaGroupId ?? null,
    status: zernioMessageStatus(message, existing?.status),
    createdAt,
    // CRM'da o'chirilgan xabar qayta sync'da tiklanmaydi.
    deletedAt:
      existing?.deletedAt ?? source?.deletedAt ?? (message.isDeleted ? zernioDate(message.deletedAt) : null),
  }

  if (existing) {
    // "[Image]" kabi o'rinbosar matn va vaqtinchalik havola saqlangan matn/faylni almashtirmaydi.
    data.text = firstNonEmpty(message.message, message.subject) ?? existing.text
    if (existing.mediaUrl && (!data.mediaUrl || isOwnStorageUrl(account.workspaceId, existing.mediaUrl))) {
      data.mediaUrl = existing.mediaUrl
      data.mediaType = existing.mediaType
    }

    const hasChanges =
      existing.direction !== data.direction ||
      existing.text !== data.text ||
      existing.mediaUrl !== data.mediaUrl ||
      existing.mediaType !== data.mediaType ||
      (existing.mediaGroupId ?? null) !== data.mediaGroupId ||
      existing.status !== data.status ||
      !isSameOptionalDate(existing.createdAt, data.createdAt) ||
      !isSameOptionalDate(existing.deletedAt, data.deletedAt)

    if (hasChanges) {
      await tx.message.update({ where: { id: existing.id }, data })
    }

    const isEdited = existing.text !== data.text
    const isReadNow = existing.status !== data.status && data.status === MessageStatus.read
    if (existing.deletedAt || !(data.deletedAt || isEdited || isReadNow)) return { createdIncoming: false }

    const ids = [existing.id]
    if (data.deletedAt && existing.mediaGroupId === externalMessageId) {
      // O'chirilgan xabar Zernio'dan fayllarsiz qaytishi mumkin, albomning qolgan qismlari ham yashirilsin.
      const albumParts = await tx.message.findMany({
        where: { workspaceId: account.workspaceId, conversationId, mediaGroupId: externalMessageId, deletedAt: null },
        select: { id: true },
      })
      ids.push(...albumParts.map((part) => part.id))
      await tx.message.updateMany({ where: { id: { in: ids } }, data: { deletedAt: data.deletedAt } })
    }
    return {
      createdIncoming: false,
      changedMessage: {
        ids,
        deleted: data.deletedAt !== null,
        ...(isEdited && { editedText: data.text }),
        read: isReadNow,
      },
    }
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
  // Mijoz o'chirib ulgurgan xabar saqlanadi, lekin "yangi xabar" sifatida e'lon qilinmaydi.
  if (inserted.count === 0 || data.deletedAt) {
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
    ...(message.attachmentSource && { isExtraAttachment: true }),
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
