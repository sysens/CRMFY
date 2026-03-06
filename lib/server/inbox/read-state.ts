import { Direction, MessageStatus } from "@prisma/client"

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

interface MarkOutboundMessagesReadInput {
  workspaceId: string
  channelAccountId: string
  externalChatIds: string[]
  externalMessageIds: string[]
  source: string
}

function normalizeIdList(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter((value) => value.length > 0))]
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

  if ((conversation.unreadCount ?? 0) === 0) {
    return conversation.id
  }

  await prisma.conversation.update({
    where: { id: conversation.id },
    data: { unreadCount: 0 },
  })

  await Promise.all([
    broadcastConversationUpdated(input.workspaceId, conversation.id, {
      unreadCount: 0,
    }),
    invalidateConversationsCache(input.workspaceId),
  ])

  logger.info(
    {
      workspaceId: input.workspaceId,
      channelAccountId: input.channelAccountId,
      conversationId: conversation.id,
      source: input.source,
    },
    "Conversation unread count reset"
  )

  return conversation.id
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

  const messages = await prisma.message.findMany({
    where: {
      workspaceId: input.workspaceId,
      conversationId: conversation.id,
      direction: Direction.out,
      externalMessageId: { in: externalMessageIds },
      status: { not: MessageStatus.read },
    },
    select: { id: true },
  })

  if (messages.length === 0) {
    return []
  }

  const messageIds = messages.map((message) => message.id)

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
