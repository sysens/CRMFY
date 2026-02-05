/**
 * Inbox Read Handler
 *
 * Foydalanuvchi Telegram ilovasida kiruvchi xabarlarni o'qiganda,
 * CRM dagi conversation.unreadCount ni nolga tushiramiz va realtime yangilaymiz.
 */

import { prisma } from '../../db'
import { logger } from '../../logger'
import { broadcastConversationUpdated } from '../../realtime'
import type { InboxReadUpdate } from '../types'

export async function handleInboxRead(data: InboxReadUpdate): Promise<void> {
  const { channelAccountId, workspaceId, chatId } = data

  try {
    const conversation = await prisma.conversation.findFirst({
      where: {
        workspaceId,
        channelAccountId,
        externalChatId: chatId,
      },
      select: { id: true, unreadCount: true },
    })

    if (!conversation) {
      logger.debug({ chatId, workspaceId }, 'Conversation not found for inbox read')
      return
    }

    // Agar allaqachon 0 bo'lsa, ortiqcha update qilmaymiz
    if ((conversation.unreadCount ?? 0) === 0) {
      return
    }

    await prisma.conversation.update({
      where: { id: conversation.id },
      data: { unreadCount: 0 },
    })

    await broadcastConversationUpdated(workspaceId, conversation.id, {
      unreadCount: 0,
    })

    logger.info(
      { conversationId: conversation.id, workspaceId, chatId },
      'Inbox read applied – unreadCount set to 0'
    )
  } catch (error) {
    logger.error({ err: error, data }, 'Failed to handle inbox read')
  }
}

