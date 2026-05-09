import { PrismaClientKnownRequestError } from "@prisma/client/runtime/library"
import type { ChannelAccount } from "@prisma/client"

import type { TransactionClient } from "@/lib/server/db/transaction-client"
import {
  getInboxConversation,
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

function avatarFromProfileLikeObject(value: Record<string, unknown>): string | null {
  return firstNonEmpty(
    typeof value.profilePicUrl === "string" ? value.profilePicUrl : null,
    typeof value.profile_picture_url === "string" ? value.profile_picture_url : null,
    typeof value.profilePicture === "string" ? value.profilePicture : null,
    typeof value.profile_picture === "string" ? value.profile_picture : null,
    typeof value.profile_pic === "string" ? value.profile_pic : null,
    typeof value.profile_pic_hd === "string" ? value.profile_pic_hd : null,
    typeof value.picture === "string" ? value.picture : null,
    typeof value.profilePhoto === "string" ? value.profilePhoto : null
  )
}

function avatarFromParticipantRecord(p: Record<string, unknown>): string | null {
  const direct = firstNonEmpty(
    typeof p.profilePicture === "string" ? p.profilePicture : null,
    typeof p.participantPicture === "string" ? p.participantPicture : null,
    typeof p.profile_pic === "string" ? p.profile_pic : null,
    typeof p.picture === "string" ? p.picture : null
  )
  if (direct) return direct

  if (p.instagramProfile && typeof p.instagramProfile === "object" && !Array.isArray(p.instagramProfile)) {
    const u = avatarFromProfileLikeObject(p.instagramProfile as Record<string, unknown>)
    if (u) return u
  }
  if (p.facebookProfile && typeof p.facebookProfile === "object" && !Array.isArray(p.facebookProfile)) {
    const u = avatarFromProfileLikeObject(p.facebookProfile as Record<string, unknown>)
    if (u) return u
  }
  return null
}

/** Zernio list- yoki detail-conversation javobidagi rasm (URL). */
export function participantAvatarUrlFromConversation(
  conversation: ZernioInboxConversation
): string | null {
  const raw = conversation as unknown as Record<string, unknown>

  const nestedParticipant =
    raw.participant && typeof raw.participant === "object" && !Array.isArray(raw.participant) ?
      avatarFromParticipantRecord(raw.participant as Record<string, unknown>)
    : null

  let fromParticipants: string | null = null
  if (Array.isArray(raw.participants)) {
    for (const p of raw.participants) {
      if (p && typeof p === "object" && !Array.isArray(p)) {
        fromParticipants = avatarFromParticipantRecord(p as Record<string, unknown>)
        if (fromParticipants) break
      }
    }
  }

  let instagramPicture: string | null = null
  const igRaw = conversation.instagramProfile
  if (igRaw && typeof igRaw === "object" && !Array.isArray(igRaw)) {
    instagramPicture = avatarFromProfileLikeObject(igRaw as Record<string, unknown>)
  }

  let facebookPicture: string | null = null
  const rawFb = raw.facebookProfile
  if (rawFb && typeof rawFb === "object" && !Array.isArray(rawFb)) {
    facebookPicture = avatarFromProfileLikeObject(rawFb as Record<string, unknown>)
  }

  const topLevel = firstNonEmpty(
    conversation.participantPicture,
    typeof raw.participant_picture === "string" ? raw.participant_picture : null,
    typeof raw.participantProfilePicture === "string" ? raw.participantProfilePicture : null
  )

  return firstNonEmpty(
    topLevel,
    nestedParticipant,
    fromParticipants,
    instagramPicture,
    facebookPicture
  )
}

/** Ayrim platformalarda rasm faqat xabar qatorida keladi. */
export function participantAvatarUrlFromMessages(messages: ZernioInboxMessage[]): string | null {
  for (const m of messages) {
    const raw = m as unknown as Record<string, unknown>
    const fromMessage = firstNonEmpty(
      typeof raw.senderPicture === "string" ? raw.senderPicture : null,
      typeof raw.sender_profile_pic === "string" ? raw.sender_profile_pic : null,
      typeof raw.senderProfilePicture === "string" ? raw.senderProfilePicture : null,
      typeof raw.profilePicture === "string" ? raw.profilePicture : null
    )
    if (fromMessage) return fromMessage

    if (raw.sender && typeof raw.sender === "object" && !Array.isArray(raw.sender)) {
      const s = raw.sender as Record<string, unknown>
      const fromSender = avatarFromParticipantRecord(s)
      if (fromSender) return fromSender
    }
  }
  return null
}

/**
 * List qatorida rasm bo‘lmasa, xabarlardan yoki GET /inbox/conversations/:id orqali boyitish.
 */
export async function resolveZernioConversationForSync(input: {
  apiKey: string
  accountId: string
  listRow: ZernioInboxConversation
  messages: ZernioInboxMessage[]
}): Promise<ZernioInboxConversation> {
  if (participantAvatarUrlFromConversation(input.listRow)) {
    return input.listRow
  }

  const fromMessages = participantAvatarUrlFromMessages(input.messages)
  if (fromMessages) {
    return { ...input.listRow, participantPicture: fromMessages }
  }

  try {
    const full = await getInboxConversation(
      input.apiKey,
      input.listRow.id,
      input.accountId
    )
    if (full.data) {
      const fromDetail = participantAvatarUrlFromConversation(full.data)
      if (fromDetail) {
        return { ...input.listRow, ...full.data }
      }
    }
  } catch {
    // Throttling yoki tarmoq — list qatori bilan davom etamiz
  }

  return input.listRow
}

export async function ensureZernioContact(
  tx: TransactionClient,
  account: ZernioSyncChannelAccount,
  conversation: ZernioInboxConversation,
  leadSourceId: string
): Promise<string> {
  const avatarUrlResolved = participantAvatarUrlFromConversation(conversation)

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
    if (avatarUrlResolved) {
      await tx.contact.update({
        where: { id: existingIdentity.contactId },
        data: { avatarUrl: avatarUrlResolved },
      })
    }
    return existingIdentity.contactId
  }

  const contact = await tx.contact.create({
    data: {
      workspaceId: account.workspaceId,
      ownerId: account.userId ?? undefined,
      name: buildContactName(conversation),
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
