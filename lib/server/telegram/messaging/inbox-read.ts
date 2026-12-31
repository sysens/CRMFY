/**
 * Inbox Read Handler
 *
 * Foydalanuvchi Telegram ilovasida kiruvchi xabarlarni o'qiganda, ular CRM'da ham o'qilgan bo'ladi.
 * Telegram'ning o'z "o'qilmagan" soni ishlatilmaydi: unda CRM'da allaqachon o'qilganlar ham bor.
 */

import { logger } from '../../logger'
import { redis } from '../../redis'
import { markInboundMessagesRead, setConversationUnreadCount } from '../../inbox/read-state'
import type { InboxReadUpdate, InboxUnreadSnapshotUpdate } from '../types'
import { buildTelegramChatIdVariants } from '../chat-id'

type ReadChat = Pick<InboxReadUpdate, 'channelAccountId' | 'workspaceId' | 'chatId'>

const READ_MARK_TTL_SEC = 3600
const readMarkKey = ({ channelAccountId, chatId }: ReadChat) => `telegram:read-up-to:${channelAccountId}:${chatId}`

const markReadUpTo = ({ channelAccountId, workspaceId, chatId }: ReadChat, maxId: number) =>
  markInboundMessagesRead({
    workspaceId,
    channelAccountId,
    externalChatIds: buildTelegramChatIdVariants(chatId),
    maxExternalMessageId: maxId,
    source: 'telegram_inbox_read',
  })

export async function handleInboxRead(data: InboxReadUpdate): Promise<void> {
  try {
    await redis
      .set(readMarkKey(data), data.maxId, { ex: READ_MARK_TTL_SEC })
      .catch((err: unknown) => logger.warn({ err }, 'Failed to keep the Telegram read mark'))
    await markReadUpTo(data, data.maxId)
  } catch (error) {
    logger.error({ err: error, data }, 'Failed to handle inbox read')
  }
}

/** With the chat open in Telegram, a message is read at once and its read mark can overtake it. */
export async function applyEarlierInboxRead(chat: ReadChat, messageId: number): Promise<void> {
  try {
    const maxId = Number(await redis.get(readMarkKey(chat)))
    if (maxId >= messageId) await markReadUpTo(chat, maxId)
  } catch (error) {
    logger.warn({ err: error, messageId }, 'Failed to apply an earlier inbox read')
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
