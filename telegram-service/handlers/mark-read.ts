import type { Redis } from 'ioredis'
import { Api } from 'telegram'
import { activeClients } from '../state'
import { logger } from '../utils/logger'
import { normalizeChatId } from '../utils/utils'
import { connectClient, resolveInputPeer } from '../utils/client-connection'
import type { MarkChatReadData } from '../utils/types'

/** Telegram message ID diapazoni (32-bit int). Barcha xabarlarni o'qilgan deb belgilash uchun. */
const MAX_MESSAGE_ID = 2147483647

/**
 * CRM dan kelgan "chatni o'qilgan deb belgilash" so'rovini qayta ishlaydi.
 *
 * GramJS da readHistory client metodi yo'q; Api.messages.ReadHistory invoke qilinadi.
 * Natijada Telegram tomonidan UpdateReadHistoryInbox keladi va
 * biz allaqachon mavjud bo'lgan pipeline orqali `inbox_read` eventini
 * CRM ga yuboramiz.
 */
export async function handleMarkChatRead(_publisher: Redis | null, data: MarkChatReadData) {
  const { channelAccountId, chatId } = data

  try {
    const client = activeClients.get(channelAccountId)
    if (!client) {
      throw new Error(`Client not found: ${channelAccountId}`)
    }

    if (!chatId || (typeof chatId !== 'string' && typeof chatId !== 'number')) {
      throw new Error(`Invalid chatId: ${chatId}`)
    }

    if (!client.connected) {
      logger.warn(`Client ${channelAccountId} not connected for mark-read, attempting reconnect...`)
      await connectClient(client)
    }

    const peer = await resolveInputPeer(client, normalizeChatId(chatId))
    await client.invoke(
      new Api.messages.ReadHistory({
        peer,
        maxId: MAX_MESSAGE_ID,
      })
    )

    logger.info(`Marked chat as read: ${channelAccountId} -> ${chatId}`)
  } catch (error) {
    logger.error(`Failed to mark chat as read for ${channelAccountId} -> ${chatId}:`, error)
  }
}

