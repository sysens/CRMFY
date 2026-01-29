import { Api } from 'telegram'
import { logger } from '../utils/logger'
import { safeRedisPublish, telegramChannels } from '../utils/redis'
import { activeClients } from '../state'
import { SyncHistoryData } from '../utils/types'
import { extractMediaInfo, extractSenderId, normalizeChatId } from '../utils/utils'
import type { Redis } from 'ioredis'

export async function handleSyncHistory(publisher: Redis | null, data: SyncHistoryData) {
  const { channelAccountId, workspaceId, chatId, limit = 100 } = data

  try {
    if (!chatId || (typeof chatId !== 'string' && typeof chatId !== 'number')) {
      throw new Error(`Invalid chatId: ${chatId}`)
    }

    const client = activeClients.get(channelAccountId)
    if (!client) {
      throw new Error(`Client not found: ${channelAccountId}`)
    }

    if (!client.connected) {
      logger.warn(`Client ${channelAccountId} not connected for history sync, attempting reconnect...`)
      try {
        await client.connect()
      } catch (error) {
        throw new Error(`Failed to connect client: ${error instanceof Error ? error.message : 'Unknown error'}`)
      }
    }

    const normalizedChatId = normalizeChatId(chatId)
    const messages = await client.getMessages(normalizedChatId, { limit })

    const batchSize = 10
    for (let i = 0; i < messages.length; i += batchSize) {
      const batch = messages.slice(i, i + batchSize)

      for (const message of batch) {
        if (message.message || message.media) {
          const senderId = extractSenderId(message as Api.Message)
          const mediaInfo = extractMediaInfo(message as Api.Message)
          const groupedId = (message as Api.Message).groupedId?.toString()

          await safeRedisPublish(
            publisher,
            telegramChannels.message,
            JSON.stringify({
              channelAccountId,
              workspaceId,
              chatId: message.chatId?.toString(),
              messageId: message.id,
              text: message.message || '',
              fromId: senderId,
              media: message.media ? true : false,
              mediaInfo,
              groupedId,
              timestamp: message.date * 1000,
              isHistory: true,
            })
          )
        }
      }

      if (i + batchSize < messages.length) {
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
    }

    await safeRedisPublish(
      publisher,
      telegramChannels.syncComplete,
      JSON.stringify({
        channelAccountId,
        chatId,
        count: messages.length,
        success: true,
      })
    )

    logger.info(`History synced: ${messages.length} messages`)
  } catch (error) {
    logger.error('Failed to sync history:', error)

    await safeRedisPublish(
      publisher,
      telegramChannels.syncComplete,
      JSON.stringify({
        channelAccountId,
        chatId,
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      })
    )
  }
}
