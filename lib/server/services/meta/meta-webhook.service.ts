import { prisma } from "@/lib/server/db"
import { PrismaClientKnownRequestError } from "@prisma/client/runtime/client"
import { Provider, Direction, MessageStatus, TimelineEntityType } from "@/lib/shared/prisma-enums"
import { emitEvent, recordTimelineEvent } from "@/lib/server/events"
import { ensureLeadSource } from "@/lib/server/lead-sources"
import { startConversationSla } from "@/lib/server/inbox/conversation-sla"
import { restoreContactOnInbound } from "@/lib/server/services/contact/contact.repository"
import { ensureLeadForConversation } from "@/lib/server/services/inbox-lead-bridge"
import { broadcastRealtime } from "@/lib/server/realtime"
import { logger } from "@/lib/server/logger"
import { decryptSecret } from "@/lib/server/crypto"
import { uploadRemoteMediaToR2 } from "@/lib/server/media-storage"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { MetaMessageAttachment } from "./meta.types"

interface MetaWebhookEntry {
  id: string
  time: number
  messaging?: Array<{
    sender: { id: string }
    recipient: { id: string }
    timestamp: number
    message?: {
      mid: string
      text?: string
      is_echo?: boolean
      attachments?: MetaMessageAttachment[]
    }
  }>
  changes?: Array<{
    field: string
    value: Record<string, unknown>
  }>
}

function isDuplicateError(error: unknown) {
  return error instanceof PrismaClientKnownRequestError && error.code === "P2002"
}

function inferMetaAttachmentMimeType(type: string | undefined): string | undefined {
  if (!type) return undefined
  const normalized = type.toLowerCase()
  if (normalized === "image") return "image/jpeg"
  if (normalized === "video") return "video/mp4"
  if (normalized === "audio") return "audio/ogg"
  if (normalized === "file") return "application/octet-stream"
  if (normalized.includes("/")) return normalized
  return undefined
}

function buildMetaAttachmentPlaceholder(type: string | undefined): string {
  const normalized = (type || "").toLowerCase()
  if (normalized === "image") return "[Image]"
  if (normalized === "video") return "[Video]"
  if (normalized === "audio") return "[Audio]"
  if (normalized === "sticker") return "[Sticker]"
  if (normalized === "file") return "[File]"
  return "[Media]"
}

function getFirstAttachment(attachments: MetaMessageAttachment[] | undefined): MetaMessageAttachment | null {
  if (!attachments?.length) return null
  const firstWithUrl = attachments.find(
    (attachment) => typeof attachment.payload?.url === "string" && attachment.payload.url.trim().length > 0
  )
  return firstWithUrl ?? null
}

async function getChannelAccessToken(channelAccountId: string): Promise<string | null> {
  const account = await prisma.channelAccount.findUnique({
    where: { id: channelAccountId },
    select: { accessTokenEncrypted: true },
  })
  if (!account?.accessTokenEncrypted) return null
  try {
    return decryptSecret(account.accessTokenEncrypted)
  } catch {
    // Ochib bo'lmagan ciphertext'ni token sifatida qaytarmaymiz — kalitsiz deb hisoblaymiz
    return null
  }
}

async function uploadMetaAttachment(params: {
  workspaceId: string
  provider: "facebook" | "instagram"
  channelAccountId: string
  externalMessageId: string
  attachment: MetaMessageAttachment
}): Promise<{ mediaUrl: string; mediaType: string } | null> {
  const remoteUrl = params.attachment.payload?.url
  if (!remoteUrl) return null

  const accessToken = await getChannelAccessToken(params.channelAccountId)
  const uploaded = await uploadRemoteMediaToR2({
    workspaceId: params.workspaceId,
    provider: params.provider,
    remoteUrl,
    mediaTypeHint: inferMetaAttachmentMimeType(params.attachment.type),
    sourceId: params.externalMessageId,
    folder: "inbound",
    requestInit: accessToken
      ? {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        }
      : undefined,
  })
  if (!uploaded) return null
  return {
    mediaUrl: uploaded.url,
    mediaType: uploaded.mediaType,
  }
}

/**
 * Meta (Instagram/Facebook) jo'natuvchisi uchun kontaktni topadi yoki yaratadi.
 * Bir vaqtda kelgan birinchi xabarlar dublikat kontakt yaratmasligi uchun
 * (workspace, provider, externalId) bo'yicha tranzaksiya darajasidagi advisory lock ishlatiladi.
 */
async function resolveMetaContactId(params: {
  workspaceId: string
  provider: typeof Provider.instagram | typeof Provider.facebook
  senderId: string
  leadSourceSlug: string
  leadSourceName: string
}): Promise<string> {
  const identityWhere = {
    workspaceId_provider_externalId: {
      workspaceId: params.workspaceId,
      provider: params.provider,
      externalId: params.senderId,
    },
  }

  const existingIdentity = await prisma.contactIdentity.findUnique({
    where: identityWhere,
    select: { contactId: true },
  })
  if (existingIdentity?.contactId) {
    return restoreContactOnInbound({
      workspaceId: params.workspaceId,
      contactId: existingIdentity.contactId,
      provider: params.provider,
    })
  }

  const leadSource = await ensureLeadSource(params.workspaceId, params.leadSourceSlug, params.leadSourceName)

  return prisma.$transaction(async (tx: TransactionClient) => {
    const lockKey = `${params.workspaceId}|${params.provider}|${params.senderId}`
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}::text))`

    const identityInTransaction = await tx.contactIdentity.findUnique({
      where: identityWhere,
      select: { contactId: true },
    })
    if (identityInTransaction?.contactId) return identityInTransaction.contactId

    const contact = await tx.contact.create({
      data: {
        workspaceId: params.workspaceId,
        name: null,
        leadSourceId: leadSource.id,
      },
      select: { id: true },
    })
    await tx.contactIdentity.create({
      data: {
        workspaceId: params.workspaceId,
        contactId: contact.id,
        provider: params.provider,
        externalId: params.senderId,
      },
    })
    return contact.id
  })
}

export async function processInstagramMessage(
  workspaceId: string,
  channelAccountId: string,
  entry: MetaWebhookEntry
): Promise<void> {
  const messagingEvents = entry.messaging ?? []
  for (const messaging of messagingEvents) {
    const senderId = messaging.sender?.id
    const recipientId = messaging.recipient?.id
    const message = messaging.message

    if (!senderId || !message || message.is_echo || senderId === recipientId) continue

    const messageId = message.mid
    const messageAt = messaging.timestamp ? new Date(messaging.timestamp) : new Date()

    try {
      const firstAttachment = getFirstAttachment(message.attachments)
      const uploadedAttachment = firstAttachment
        ? await uploadMetaAttachment({
            workspaceId,
            provider: Provider.instagram,
            channelAccountId,
            externalMessageId: messageId,
            attachment: firstAttachment,
          })
        : null

      const text =
        message.text?.trim() ||
        (firstAttachment ? buildMetaAttachmentPlaceholder(firstAttachment.type) : "")
      if (!text && !uploadedAttachment?.mediaUrl) continue

      logger.info({ workspaceId, senderId, messageId }, "[instagram] webhook message")

      const contactId = await resolveMetaContactId({
        workspaceId,
        provider: Provider.instagram,
        senderId,
        leadSourceSlug: "instagram",
        leadSourceName: "Instagram",
      })

      const conversation = await prisma.conversation.upsert({
        where: {
          workspaceId_channelAccountId_externalChatId: {
            workspaceId,
            channelAccountId,
            externalChatId: senderId,
          },
        },
        update: {
          lastMessageAt: messageAt,
          unreadCount: { increment: 1 },
          contactId,
          channelAccountId,
          archivedAt: null,
          deletedAt: null,
          ...startConversationSla(messageAt),
        },
        create: {
          workspaceId,
          channelAccountId,
          externalChatId: senderId,
          contactId,
          lastMessageAt: messageAt,
          unreadCount: 1,
          ...startConversationSla(messageAt),
        },
      })

      const savedMessage = await prisma.message.create({
        data: {
          workspaceId,
          conversationId: conversation.id,
          direction: Direction.in,
          externalMessageId: messageId,
          text,
          mediaUrl: uploadedAttachment?.mediaUrl ?? undefined,
          mediaType: uploadedAttachment?.mediaType ?? undefined,
          status: MessageStatus.sent,
          createdAt: messageAt,
        },
      })

      // Centralized rejimda yangi suhbat uchun UNASSIGNED Lead yaratamiz
      await ensureLeadForConversation({
        workspaceId,
        conversationId: conversation.id,
        contactId,
        provider: Provider.instagram,
        providerLabel: "Instagram",
      })

      await recordTimelineEvent({
        workspaceId,
        entityType: TimelineEntityType.conversation,
        entityId: conversation.id,
        type: "message.received.instagram",
        payload: {
          messageId: savedMessage.id,
          text,
          mediaUrl: savedMessage.mediaUrl,
          mediaType: savedMessage.mediaType,
        },
      })

      await emitEvent({
        name: "message.received",
        workspaceId,
        entityType: TimelineEntityType.conversation,
        entityId: conversation.id,
        payload: {
          conversationId: conversation.id,
          messageId: savedMessage.id,
          channel: Provider.instagram,
        },
      })

      broadcastRealtime(workspaceId, {
        type: "message.received",
        payload: {
          conversationId: conversation.id,
          messageId: savedMessage.id,
          message: {
            id: savedMessage.id,
            text: savedMessage.text,
            mediaType: savedMessage.mediaType,
            mediaUrl: savedMessage.mediaUrl,
            hasMedia: Boolean(savedMessage.mediaUrl),
            direction: savedMessage.direction,
            createdAt: savedMessage.createdAt,
          },
        },
      })
    } catch (error) {
      logger.error({ err: error, senderId, messageId }, "[instagram] webhook process failed")
    }
  }
}

export async function processFacebookMessage(
  workspaceId: string,
  channelAccountId: string,
  entry: MetaWebhookEntry
): Promise<void> {
  const messagingEvents = entry.messaging ?? []
  for (const messaging of messagingEvents) {
    const senderId = messaging.sender?.id
    const recipientId = messaging.recipient?.id
    const message = messaging.message

    if (!senderId || !message || message.is_echo || senderId === recipientId) continue

    const messageId = message.mid
    const messageAt = messaging.timestamp ? new Date(messaging.timestamp) : new Date()

    let idempotencyId: string | null = null
    try {
      const idempotent = await prisma.webhookIdempotency.create({
        data: {
          workspaceId,
          provider: Provider.facebook,
          externalEventId: messageId,
        },
        select: { id: true },
      })
      idempotencyId = idempotent.id
    } catch (error) {
      if (isDuplicateError(error)) {
        logger.debug({ workspaceId, messageId }, "[facebook] duplicate webhook message ignored")
        continue
      }
      throw error
    }

    try {
      const firstAttachment = getFirstAttachment(message.attachments)
      const uploadedAttachment = firstAttachment
        ? await uploadMetaAttachment({
            workspaceId,
            provider: Provider.facebook,
            channelAccountId,
            externalMessageId: messageId,
            attachment: firstAttachment,
          })
        : null

      const text =
        message.text?.trim() ||
        (firstAttachment ? buildMetaAttachmentPlaceholder(firstAttachment.type) : "")
      if (!text && !uploadedAttachment?.mediaUrl) continue

      logger.info({ workspaceId, senderId, messageId }, "[facebook] webhook message")

      const contactId = await resolveMetaContactId({
        workspaceId,
        provider: Provider.facebook,
        senderId,
        leadSourceSlug: "facebook",
        leadSourceName: "Facebook Messenger",
      })

      const conversation = await prisma.conversation.upsert({
        where: {
          workspaceId_channelAccountId_externalChatId: {
            workspaceId,
            channelAccountId,
            externalChatId: senderId,
          },
        },
        update: {
          lastMessageAt: messageAt,
          unreadCount: { increment: 1 },
          contactId,
          channelAccountId,
          archivedAt: null,
          deletedAt: null,
          ...startConversationSla(messageAt),
        },
        create: {
          workspaceId,
          channelAccountId,
          externalChatId: senderId,
          contactId,
          lastMessageAt: messageAt,
          unreadCount: 1,
          ...startConversationSla(messageAt),
        },
      })

      const savedMessage = await prisma.message.create({
        data: {
          workspaceId,
          conversationId: conversation.id,
          direction: Direction.in,
          externalMessageId: messageId,
          text,
          mediaUrl: uploadedAttachment?.mediaUrl ?? undefined,
          mediaType: uploadedAttachment?.mediaType ?? undefined,
          status: MessageStatus.sent,
          createdAt: messageAt,
        },
      })

      // Centralized rejimda yangi suhbat uchun UNASSIGNED Lead yaratamiz
      await ensureLeadForConversation({
        workspaceId,
        conversationId: conversation.id,
        contactId,
        provider: Provider.facebook,
        providerLabel: "Facebook Messenger",
      })

      await recordTimelineEvent({
        workspaceId,
        entityType: TimelineEntityType.conversation,
        entityId: conversation.id,
        type: "message.received.facebook",
        payload: {
          messageId: savedMessage.id,
          text,
          mediaUrl: savedMessage.mediaUrl,
          mediaType: savedMessage.mediaType,
        },
      })

      await emitEvent({
        name: "message.received",
        workspaceId,
        entityType: TimelineEntityType.conversation,
        entityId: conversation.id,
        payload: {
          conversationId: conversation.id,
          messageId: savedMessage.id,
          channel: Provider.facebook,
        },
      })

      broadcastRealtime(workspaceId, {
        type: "message.received",
        payload: {
          conversationId: conversation.id,
          messageId: savedMessage.id,
          message: {
            id: savedMessage.id,
            text: savedMessage.text,
            mediaType: savedMessage.mediaType,
            mediaUrl: savedMessage.mediaUrl,
            hasMedia: Boolean(savedMessage.mediaUrl),
            direction: savedMessage.direction,
            createdAt: savedMessage.createdAt,
          },
        },
      })
    } catch (error) {
      if (idempotencyId) {
        await prisma.webhookIdempotency.delete({ where: { id: idempotencyId } }).catch(() => {})
      }
      throw error
    }
  }
}
