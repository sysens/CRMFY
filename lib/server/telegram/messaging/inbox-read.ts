/**
 * Inbox Read Handler
 *
 * Foydalanuvchi Telegram ilovasida kiruvchi xabarlarni o'qiganda,
 * CRM dagi conversation.unreadCount ni nolga tushiramiz va realtime yangilaymiz.
 */

import { logger } from '../../logger'
import { resetConversationUnreadCount, setConversationUnreadCount } from '../../inbox/read-state'
import type { InboxReadUpdate, InboxUnreadSnapshotUpdate } from '../types'
import { buildTelegramChatIdVariants } from '../chat-id'

export async function handleInboxRead(data: InboxReadUpdate): Promise<void> {
  const { channelAccountId, workspaceId, chatId } = data

  try {
    const chatIdVariants = buildTelegramChatIdVariants(chatId)
    const conversationId = await resetConversationUnreadCount({
      workspaceId,
      channelAccountId,
      externalChatIds: chatIdVariants,
      source: 'telegram_inbox_read',
    })

    if (!conversationId) {
      return
    }

    logger.info(
      { conversationId, workspaceId, chatId },
      'Inbox read applied – unreadCount set to 0'
    )
  } catch (error) {
    logger.error({ err: error, data }, 'Failed to handle inbox read')
  }
}

export async function handleInboxUnreadSnapshot(data: InboxUnreadSnapshotUpdate): Promise<void> {
  const { channelAccountId, workspaceId, chatId, unreadCount } = data

  try {
    const chatIdVariants = buildTelegramChatIdVariants(chatId)
    const conversationId = await setConversationUnreadCount({
      workspaceId,
      channelAccountId,
      externalChatIds: chatIdVariants,
      unreadCount,
      source: 'telegram_unread_snapshot',
    })

    if (!conversationId) {
      return
    }

    logger.info(
      { conversationId, workspaceId, chatId, unreadCount },
      'Inbox unread snapshot applied'
    )
  } catch (error) {
    logger.error({ err: error, data }, 'Failed to handle inbox unread snapshot')
  }
}
