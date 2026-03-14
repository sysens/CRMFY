import { prisma } from "./db"
import { Provider, Direction, MessageStatus, TimelineEntityType } from "@/lib/shared/prisma-enums"
import { emitEvent, recordTimelineEvent } from "./events"
import { ensureLeadSource } from "./lead-sources"
import { broadcastRealtime } from "./realtime"
import { logger } from "./logger"

const SLEEKFLOW_API_BASE = "https://api.sleekflow.io/v1"

export async function sendSleekFlowMessage(
  apiKey: string,
  externalChatId: string,
  text: string
) {
  const response = await fetch(`${SLEEKFLOW_API_BASE}/messages`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      recipient: externalChatId,
      message: {
        type: "text",
        text: text,
      },
    }),
  })

  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: "Unknown error" }))
    throw new Error(error.message || `SleekFlow API error: ${response.status}`)
  }

  return response.json()
}

interface SleekFlowWebhookPayload {
  event?: string
  data?: {
    senderId?: string
    contactId?: string
    from?: string
    text?: string
    message?: { text?: string }
    content?: string
    channel?: string
    messageId?: string
    id?: string
  }
  senderId?: string
  contactId?: string
  from?: string
  text?: string
  message?: { text?: string }
  content?: string
  channel?: string
  messageId?: string
  id?: string
}

export async function processSleekFlowWebhook(
  workspaceId: string,
  channelAccountId: string,
  payload: SleekFlowWebhookPayload
): Promise<void> {
  logger.info({ payload }, "[sleekflow webhook processing]")

  // SleekFlow webhook format can vary, but typically:
  // payload.event === 'message.received'
  // payload.data contains message details

  const eventType = payload.event
  if (eventType !== "message.received" && eventType !== "message") {
    return
  }

  const data = payload.data || payload
  const senderId = data.senderId || data.contactId || data.from
  const text = data.text || data.message?.text || data.content
  const channel = data.channel || "tiktok" // Default to tiktok as per user request context
  const messageId = data.messageId || data.id || Date.now().toString()

  if (!senderId || !text) {
    logger.warn({ senderId, text }, "[sleekflow webhook] Missing senderId or text")
    return
  }

  // 1. Find or create contact
  const existingIdentity = await prisma.contactIdentity.findUnique({
    where: {
      workspaceId_provider_externalId: {
        workspaceId,
        provider: Provider.sleekflow,
        externalId: senderId,
      },
    },
  })

  let contactId = existingIdentity?.contactId
  if (!contactId) {
    const leadSource = await ensureLeadSource(workspaceId, "sleekflow", "SleekFlow")
    const contact = await prisma.contact.create({
      data: {
        workspaceId,
        name: `SleekFlow User ${senderId.slice(-6)}`,
        leadSourceId: leadSource.id,
      },
    })
    contactId = contact.id
    await prisma.contactIdentity.create({
      data: {
        workspaceId,
        contactId,
        provider: Provider.sleekflow,
        externalId: senderId,
      },
    })
  }

  // 2. Upsert conversation
  const conversation = await prisma.conversation.upsert({
    where: {
      workspaceId_channelAccountId_externalChatId: {
        workspaceId,
        channelAccountId,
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

  // 3. Save message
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

  // 4. Record events
  await recordTimelineEvent({
    workspaceId,
    entityType: TimelineEntityType.conversation,
    entityId: conversation.id,
    type: `message.received.sleekflow`,
    payload: { messageId: savedMessage.id, text, channel },
  })

  await emitEvent({
    name: "message.received",
    workspaceId,
    entityType: TimelineEntityType.conversation,
    entityId: conversation.id,
    payload: {
      conversationId: conversation.id,
      messageId: savedMessage.id,
      channel: Provider.sleekflow,
    },
  })

  // 5. Broadcast realtime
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
