import { PrismaClientKnownRequestError, type JsonObject } from "@prisma/client/runtime/library"
import { Direction, MessageStatus, Provider, TimelineEntityType } from "@/lib/shared/prisma-enums"
import { prisma } from "@/lib/server/db"
import { ensureLeadSource } from "@/lib/server/lead-sources"
import { ensureLeadForConversation } from "@/lib/server/services/inbox-lead-bridge"
import { emitEvent, recordTimelineEvent } from "@/lib/server/events"
import { broadcastRealtime } from "@/lib/server/realtime"
import { telegramMediaQueue } from "@/lib/server/queue"
import type { TelegramMessage } from "./types"
import { getMediaInfo } from "./media"
import { logger } from "@/lib/server/logger"

export function isDuplicateError(error: unknown): boolean {
  return error instanceof PrismaClientKnownRequestError && error.code === "P2002"
}

export async function recordWebhookLog(params: {
  workspaceId: string
  externalEventId: string
  status: string
  deduped?: boolean
  message?: string
  metadata?: Record<string, unknown>
}) {
  const log = await prisma.webhookLog.create({
    data: {
      workspaceId: params.workspaceId,
      provider: Provider.telegram,
      externalEventId: params.externalEventId,
      status: params.status,
      deduped: params.deduped ?? false,
      message: params.message,
      metadata: params.metadata as JsonObject,
    },
  })

  broadcastRealtime(params.workspaceId, {
    type: "webhook.log",
    payload: {
      id: log.id,
      provider: log.provider,
      externalEventId: log.externalEventId,
      status: log.status,
      deduped: log.deduped,
      message: log.message,
      metadata: log.metadata,
      createdAt: log.createdAt,
    },
  })
}

export async function findOrCreateContact(
  workspaceId: string,
  chatId: string,
  contactName: string,
  username?: string,
  ownerId?: string | null
): Promise<string> {
  const existingIdentity = await prisma.contactIdentity.findUnique({
    where: {
      workspaceId_provider_externalId: {
        workspaceId,
        provider: Provider.telegram,
        externalId: chatId,
      },
    },
  })

  if (existingIdentity?.contactId) {
    return existingIdentity.contactId
  }

  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { inboxRoutingMode: true },
  })
  const isCentralizedRouting = workspace?.inboxRoutingMode === "centralized"
  const leadSource = await ensureLeadSource(workspaceId, "telegram", "Telegram")
  const contact = await prisma.contact.create({
    data: {
      workspaceId,
      ownerId: isCentralizedRouting ? undefined : ownerId ?? undefined,
      name: contactName,
      leadSourceId: leadSource.id,
      utmSource: "telegram",
    },
  })

  await prisma.contactIdentity.create({
    data: {
      workspaceId,
      contactId: contact.id,
      provider: Provider.telegram,
      externalId: chatId,
      username,
    },
  })

  if (!isCentralizedRouting) {
    const lead = await prisma.lead.create({
      data: {
        workspaceId,
        ownerId: ownerId ?? undefined,
        contactId: contact.id,
        title: `Telegram: ${contactName}`,
        name: contactName,
        leadSourceId: leadSource.id,
        utmSource: "telegram",
        status: "NEW",
      },
    })

    broadcastRealtime(workspaceId, {
      type: "lead.created",
      payload: { leadId: lead.id, name: contactName, source: "Telegram" },
    })
  }

  return contact.id
}

export async function saveIncomingMessage(params: {
  workspaceId: string
  accountId: string
  ownerId?: string | null
  chatId: string
  contactId: string
  message: TelegramMessage
}): Promise<{ conversationId: string; messageId: string; duplicate?: boolean }> {
  const { workspaceId, accountId, ownerId, chatId, contactId, message } = params
  const messageAt = new Date(message.date * 1000)
  const text = message.text ?? message.caption ?? ""
  const mediaInfo = getMediaInfo(message)
  const slaBreachAt = new Date(Date.now() + 60 * 60 * 1000)
  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { inboxRoutingMode: true },
  })
  const isCentralizedRouting = workspace?.inboxRoutingMode === "centralized"

  // Conversation is ensured first, but unread/lastMessageAt/SLA are only touched after the
  // message row is actually inserted, so duplicates / failed inserts never inflate the counter.
  const conversation = await prisma.conversation.upsert({
    where: {
      workspaceId_channelAccountId_externalChatId: {
        workspaceId,
        channelAccountId: accountId,
        externalChatId: chatId,
      },
    },
    update: {
      contactId,
      channelAccountId: accountId,
      archivedAt: null,
      deletedAt: null,
    },
    create: {
      workspaceId,
      channelAccountId: accountId,
      assignedUserId: isCentralizedRouting ? undefined : ownerId ?? undefined,
      externalChatId: chatId,
      contactId,
      lastMessageAt: messageAt,
      unreadCount: 0,
      archivedAt: null,
      deletedAt: null,
      slaBreachAt,
      slaStatus: "ok",
    },
    select: { id: true },
  })

  const externalMessageId = String(message.message_id)
  let savedMessage: Awaited<ReturnType<typeof prisma.message.create>>
  try {
    savedMessage = await prisma.message.create({
      data: {
        workspaceId,
        conversationId: conversation.id,
        direction: Direction.in,
        externalMessageId,
        mediaGroupId: message.media_group_id,
        text,
        mediaUrl: mediaInfo ? `pending:${mediaInfo.fileId}` : null,
        mediaType: mediaInfo?.mediaType || null,
        status: MessageStatus.sent,
        createdAt: messageAt,
      },
    })
  } catch (error) {
    if (!isDuplicateError(error)) throw error

    // Same Telegram message already stored (redelivery) – no counters, no events.
    const existing = await prisma.message.findFirst({
      where: { workspaceId, conversationId: conversation.id, externalMessageId },
      select: { id: true },
    })
    logger.info(
      { workspaceId, conversationId: conversation.id, externalMessageId },
      "Telegram webhook message already stored; skipping duplicate"
    )
    return { conversationId: conversation.id, messageId: existing?.id ?? "", duplicate: true }
  }

  await prisma.conversation.update({
    where: { id: conversation.id },
    data: {
      lastMessageAt: messageAt,
      unreadCount: { increment: 1 },
      slaBreachAt,
      slaStatus: "ok",
    },
  })

  if (mediaInfo) {
    try {
      await telegramMediaQueue.add("process-media", {
        channelAccountId: accountId,
        workspaceId,
        conversationId: conversation.id,
        messageId: savedMessage.id,
        fileId: mediaInfo.fileId,
        fileName: `${workspaceId}/telegram/${mediaInfo.fileName}`,
        mediaType: mediaInfo.mediaType,
      })
    } catch (error) {
      logger.error({ err: error }, "Failed to add media to queue")
    }
  }

  // Centralized rejimda yangi suhbat uchun UNASSIGNED Lead yaratamiz
  await ensureLeadForConversation({
    workspaceId,
    conversationId: conversation.id,
    contactId,
    provider: Provider.telegram,
    providerLabel: "Telegram",
  })

  await recordTimelineEvent({
    workspaceId,
    entityType: TimelineEntityType.conversation,
    entityId: conversation.id,
    type: "message.received.telegram",
    payload: {
      messageId: savedMessage.id,
      externalMessageId: savedMessage.externalMessageId,
      text: savedMessage.text,
      mediaUrl: savedMessage.mediaUrl,
      mediaType: savedMessage.mediaType,
      chatId,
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
      channel: Provider.telegram,
    },
  })

  broadcastRealtime(workspaceId, {
    type: "message.received",
    payload: {
      conversationId: conversation.id,
      messageId: savedMessage.id,
      message: savedMessage,
    },
  })

  return { conversationId: conversation.id, messageId: savedMessage.id }
}
