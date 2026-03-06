/**
 * Inbox Read Handler
 *
 * Foydalanuvchi Telegram ilovasida kiruvchi xabarlarni o'qiganda,
 * CRM dagi conversation.unreadCount ni nolga tushiramiz va realtime yangilaymiz.
 */

import { logger } from '../../logger'
import { resetConversationUnreadCount } from '../../inbox/read-state'
import type { InboxReadUpdate } from '../types'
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
