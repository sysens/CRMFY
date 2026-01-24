import { prisma } from "@/lib/server/db"
import { Provider, Direction, MessageStatus, TimelineEntityType } from "@prisma/client"
import { emitEvent, recordTimelineEvent } from "@/lib/server/events"
import { ensureLeadSource } from "@/lib/server/lead-sources"
import { broadcastRealtime } from "@/lib/server/realtime"
import { logger } from "@/lib/server/logger"
import { MetaMessageAttachment } from "./meta.types"

interface MetaWebhookEntry {
  id: string
  time: number
  messaging?: Array<{
    sender: { id: string }
    recipient: { id: string }
    timestamp: number
    message?: { mid: string; text?: string; attachments?: MetaMessageAttachment[] }
  }>
  changes?: Array<{
    field: string
    value: Record<string, unknown>
  }>
}

export async function processInstagramMessage(
  workspaceId: string,
  channelAccountId: string,
  entry: MetaWebhookEntry
): Promise<void> {
  const messaging = entry.messaging?.[0]
  if (!messaging) return

  const senderId = messaging.sender?.id
  const recipientId = messaging.recipient?.id
  const message = messaging.message

  if (!senderId || !message || senderId === recipientId) return

  const text = message.text || ""
  const messageId = message.mid

  if (!text.trim()) return

  logger.info({ workspaceId, senderId, messageId }, "[instagram] webhook message")

  const existingIdentity = await prisma.contactIdentity.findUnique({
    where: {
      workspaceId_provider_externalId: {
        workspaceId,
        provider: Provider.instagram,
        externalId: senderId,
      },
    },
  })

  let contactId = existingIdentity?.contactId
  if (!contactId) {
    const leadSource = await ensureLeadSource(workspaceId, "instagram", "Instagram")
    const contact = await prisma.contact.create({
      data: {
        workspaceId,
        name: `Instagram User ${senderId.slice(-6)}`,
        leadSourceId: leadSource.id,
      },
    })
    contactId = contact.id
    await prisma.contactIdentity.create({
      data: {
        workspaceId,
        contactId,
        provider: Provider.instagram,
        externalId: senderId,
      },
    })
  }

  // Use channelAccountId if needed for conversation creation or updates
  // Here we use existing logic but explicit undefined check might be needed if prisma types require it
  // Assuming optional

  const conversation = await prisma.conversation.upsert({
    where: {
      workspaceId_externalChatId: {
        workspaceId,
        externalChatId: senderId,
      },
    },
    update: {
      lastMessageAt: new Date(),
      unreadCount: { increment: 1 },
      contactId,
      channelAccountId,
    },
    create: {
      workspaceId,
      channelAccountId,
      externalChatId: senderId,
      contactId,
      lastMessageAt: new Date(),
      unreadCount: 1,
    },
  })

  const savedMessage = await prisma.message.create({
    data: {
      workspaceId,
      conversationId: conversation.id,
      direction: Direction.in,
      externalMessageId: messageId,
      text,
      status: MessageStatus.sent,
    },
  })

  await recordTimelineEvent({
    workspaceId,
    entityType: TimelineEntityType.conversation,
    entityId: conversation.id,
    type: "message.received.instagram",
    payload: { messageId: savedMessage.id, text },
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
        direction: savedMessage.direction,
        createdAt: savedMessage.createdAt,
      },
    },
  })
}

export async function processFacebookMessage(
  workspaceId: string,
  channelAccountId: string,
  entry: MetaWebhookEntry
): Promise<void> {
  const messaging = entry.messaging?.[0]
  if (!messaging) return

  const senderId = messaging.sender?.id
  const recipientId = messaging.recipient?.id
  const message = messaging.message

  if (!senderId || !message || senderId === recipientId) return

  const text = message.text || ""
  const messageId = message.mid

  if (!text.trim()) return

  logger.info({ workspaceId, senderId, messageId }, "[facebook] webhook message")

  const existingIdentity = await prisma.contactIdentity.findUnique({
    where: {
      workspaceId_provider_externalId: {
        workspaceId,
        provider: Provider.facebook,
        externalId: senderId,
      },
    },
  })

  let contactId = existingIdentity?.contactId
  if (!contactId) {
    const leadSource = await ensureLeadSource(workspaceId, "facebook", "Facebook Messenger")
    const contact = await prisma.contact.create({
      data: {
        workspaceId,
        name: `Facebook User ${senderId.slice(-6)}`,
        leadSourceId: leadSource.id,
      },
    })
    contactId = contact.id
    await prisma.contactIdentity.create({
      data: {
        workspaceId,
        contactId,
        provider: Provider.facebook,
        externalId: senderId,
      },
    })
  }

  const conversation = await prisma.conversation.upsert({
    where: {
      workspaceId_externalChatId: {
        workspaceId,
        externalChatId: senderId,
      },
    },
    update: {
      lastMessageAt: new Date(),
      unreadCount: { increment: 1 },
      contactId,
      channelAccountId,
    },
    create: {
      workspaceId,
      channelAccountId,
      externalChatId: senderId,
      contactId,
      lastMessageAt: new Date(),
      unreadCount: 1,
    },
  })

  const savedMessage = await prisma.message.create({
    data: {
      workspaceId,
      conversationId: conversation.id,
      direction: Direction.in,
      externalMessageId: messageId,
      text,
      status: MessageStatus.sent,
    },
  })

  await recordTimelineEvent({
    workspaceId,
    entityType: TimelineEntityType.conversation,
    entityId: conversation.id,
    type: "message.received.facebook",
    payload: { messageId: savedMessage.id, text },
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
        direction: savedMessage.direction,
        createdAt: savedMessage.createdAt,
      },
    },
  })
}
