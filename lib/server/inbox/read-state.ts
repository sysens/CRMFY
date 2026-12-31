import { Direction, MessageStatus } from "@/lib/shared/prisma-enums"

import { invalidateConversationsCache } from "@/lib/server/cache/workspace-cache"
import { prisma } from "@/lib/server/db"
import { logger } from "@/lib/server/logger"
import { broadcastConversationUpdated, broadcastRealtime } from "@/lib/server/realtime"

interface ResetConversationUnreadInput {
  workspaceId: string
  channelAccountId: string
  externalChatIds: string[]
  source: string
}

interface MessageIdRow {
  id: string
}

interface MarkOutboundMessagesReadInput {
  workspaceId: string
  channelAccountId: string
  externalChatIds: string[]
  externalMessageIds: string[]
  source: string
}

interface MarkInboundMessagesReadInput {
  workspaceId: string
  channelAccountId: string
  externalChatIds: string[]
  /** For channels whose message ids are growing numbers. */
  maxExternalMessageId: number
  source: string
}

interface ResetConversationUnreadByIdInput {
  workspaceId: string
  conversationId: string
  source: string
}

interface SetConversationUnreadInput {
  workspaceId: string
  channelAccountId: string
  externalChatIds: string[]
  unreadCount: number
  source: string
}

function normalizeIdList(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter((value) => value.length > 0))]
}

function normalizeUnreadCount(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.trunc(value))
}

async function applyUnreadReset(params: {
  workspaceId: string
  conversationId: string
  unreadCount: number | null
  source: string
  channelAccountId?: string
  externalChatIds?: string[]
}): Promise<string> {
  if ((params.unreadCount ?? 0) === 0) {
    return params.conversationId
  }

  await prisma.conversation.update({
    where: { id: params.conversationId },
    data: { unreadCount: 0 },
  })

  await Promise.all([
    broadcastConversationUpdated(params.workspaceId, params.conversationId, {
      unreadCount: 0,
    }),
    invalidateConversationsCache(params.workspaceId),
  ])

  logger.info(
    {
      workspaceId: params.workspaceId,
      channelAccountId: params.channelAccountId,
      externalChatIds: params.externalChatIds,
      conversationId: params.conversationId,
      source: params.source,
    },
    "Conversation unread count reset"
  )

  return params.conversationId
}

/**
 * The chat was read in the channel's own app up to `maxExternalMessageId`: only later messages stay
 * unread. A chat that was already read in the CRM stays read.
 */
export async function markInboundMessagesRead(input: MarkInboundMessagesReadInput): Promise<void> {
  const { workspaceId, channelAccountId, maxExternalMessageId, source } = input
  const conversation = await prisma.conversation.findFirst({
    where: { workspaceId, channelAccountId, externalChatId: { in: normalizeIdList(input.externalChatIds) } },
    select: { id: true, unreadCount: true },
  })
  if (!conversation || conversation.unreadCount <= 0) return

  const unreadMessages = await prisma.message.findMany({
    where: { conversationId: conversation.id, direction: Direction.in, deletedAt: null },
    orderBy: { createdAt: "desc" },
    take: conversation.unreadCount,
    select: { externalMessageId: true },
  })
  const stillUnread = unreadMessages.filter(
    ({ externalMessageId }) => Number(externalMessageId) > maxExternalMessageId
  ).length
  if (stillUnread === conversation.unreadCount) return

  // Subtracted, not set: a message may arrive in between.
  const [updated] = await prisma.conversation.updateManyAndReturn({
    where: { id: conversation.id, unreadCount: { gte: conversation.unreadCount } },
    data: { unreadCount: { decrement: conversation.unreadCount - stillUnread } },
    select: { unreadCount: true },
  })
  if (!updated) return

  await Promise.all([
    broadcastConversationUpdated(workspaceId, conversation.id, { unreadCount: updated.unreadCount }),
    invalidateConversationsCache(workspaceId),
  ])
  logger.info(
    { workspaceId, channelAccountId, conversationId: conversation.id, unreadCount: updated.unreadCount, source },
    "Inbound messages marked as read"
  )
}

export async function setConversationUnreadCount(
  input: SetConversationUnreadInput
): Promise<string | null> {
  const externalChatIds = normalizeIdList(input.externalChatIds)
  if (externalChatIds.length === 0) {
    return null
  }

  const nextUnreadCount = normalizeUnreadCount(input.unreadCount)
  const conversation = await prisma.conversation.findFirst({
    where: {
      workspaceId: input.workspaceId,
      channelAccountId: input.channelAccountId,
      externalChatId: { in: externalChatIds },
    },
    select: {
      id: true,
      unreadCount: true,
    },
  })

  if (!conversation) {
    logger.debug(
      {
        workspaceId: input.workspaceId,
        channelAccountId: input.channelAccountId,
        externalChatIds,
        source: input.source,
      },
      "Conversation not found for unread snapshot"
    )
    return null
  }

  if ((conversation.unreadCount ?? 0) === nextUnreadCount) {
    return conversation.id
  }

  await prisma.conversation.update({
    where: { id: conversation.id },
    data: { unreadCount: nextUnreadCount },
  })

  await Promise.all([
    broadcastConversationUpdated(input.workspaceId, conversation.id, {
      unreadCount: nextUnreadCount,
    }),
    invalidateConversationsCache(input.workspaceId),
  ])

  logger.info(
    {
      workspaceId: input.workspaceId,
      channelAccountId: input.channelAccountId,
      externalChatIds,
      conversationId: conversation.id,
      unreadCount: nextUnreadCount,
      source: input.source,
    },
    "Conversation unread count synced"
  )

  return conversation.id
}

export async function resetConversationUnreadCount(
  input: ResetConversationUnreadInput
): Promise<string | null> {
  const externalChatIds = normalizeIdList(input.externalChatIds)
  if (externalChatIds.length === 0) {
    return null
  }

  const conversation = await prisma.conversation.findFirst({
    where: {
      workspaceId: input.workspaceId,
      channelAccountId: input.channelAccountId,
      externalChatId: { in: externalChatIds },
    },
    select: {
      id: true,
      unreadCount: true,
    },
  })

  if (!conversation) {
    logger.debug(
      {
        workspaceId: input.workspaceId,
        channelAccountId: input.channelAccountId,
        externalChatIds,
        source: input.source,
      },
      "Conversation not found for unread reset"
    )
    return null
  }

  return applyUnreadReset({
    workspaceId: input.workspaceId,
    channelAccountId: input.channelAccountId,
    externalChatIds,
    conversationId: conversation.id,
    unreadCount: conversation.unreadCount,
    source: input.source,
  })
}

export async function resetConversationUnreadCountByConversationId(
  input: ResetConversationUnreadByIdInput
): Promise<string | null> {
  const conversation = await prisma.conversation.findFirst({
    where: {
      id: input.conversationId,
      workspaceId: input.workspaceId,
    },
    select: {
      id: true,
      unreadCount: true,
    },
  })

  if (!conversation) {
    logger.debug(
      {
        workspaceId: input.workspaceId,
        conversationId: input.conversationId,
        source: input.source,
      },
      "Conversation not found for direct unread reset"
    )
    return null
  }

  return applyUnreadReset({
    workspaceId: input.workspaceId,
    conversationId: conversation.id,
    unreadCount: conversation.unreadCount,
    source: input.source,
  })
}

export async function markOutboundMessagesRead(
  input: MarkOutboundMessagesReadInput
): Promise<string[]> {
  const externalChatIds = normalizeIdList(input.externalChatIds)
  const externalMessageIds = normalizeIdList(input.externalMessageIds)

  if (externalChatIds.length === 0 || externalMessageIds.length === 0) {
    return []
  }

  const conversation = await prisma.conversation.findFirst({
    where: {
      workspaceId: input.workspaceId,
      channelAccountId: input.channelAccountId,
      externalChatId: { in: externalChatIds },
    },
    select: { id: true },
  })

  if (!conversation) {
    logger.debug(
      {
        workspaceId: input.workspaceId,
        channelAccountId: input.channelAccountId,
        externalChatIds,
        source: input.source,
      },
      "Conversation not found for outbound read sync"
    )
    return []
  }

  const messages = (await prisma.message.findMany({
    where: {
      workspaceId: input.workspaceId,
      conversationId: conversation.id,
      direction: Direction.out,
      externalMessageId: { in: externalMessageIds },
      status: { not: MessageStatus.read },
    },
    select: { id: true },
  })) as MessageIdRow[]

  if (messages.length === 0) {
    return []
  }

  const messageIds = messages.map((message: MessageIdRow) => message.id)

  await prisma.message.updateMany({
    where: { id: { in: messageIds } },
    data: { status: MessageStatus.read },
  })

  await broadcastRealtime(input.workspaceId, {
    type: "message.read",
    payload: {
      conversationId: conversation.id,
      messageIds,
    },
  })

  logger.info(
    {
      workspaceId: input.workspaceId,
      channelAccountId: input.channelAccountId,
      conversationId: conversation.id,
      messageIds,
      source: input.source,
    },
    "Outbound messages marked as read"
  )

  return messageIds
}
