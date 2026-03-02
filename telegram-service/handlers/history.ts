import { Api } from 'telegram'
import { logger } from '../utils/logger'
import { safeRedisPublish, telegramChannels } from '../utils/redis'
import { activeClients } from '../state'
import { SyncHistoryData } from '../utils/types'
import { extractMediaInfo, extractSenderId, normalizeChatId } from '../utils/utils'
import { formatTelegramEntitiesToMarkdown } from '../utils/format-entities'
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
          const chatIdStr = message.chatId?.toString()
          const isOutgoing = Boolean((message as Api.Message).out)

          // Bot chatlar (masalan BotFather) tarix sinxronida ham inboxga tushmasin.
          if (isOutgoing && chatIdStr) {
            try {
              const peerEntity = await client.getEntity(chatIdStr)
              if (peerEntity && 'firstName' in peerEntity && (peerEntity as Api.User).bot) {
                continue
              }
            } catch {
              // ignore and continue with normal flow
            }
          }

          let firstName: string | undefined
          let lastName: string | undefined
          let username: string | undefined
          let phone: string | undefined

          if (senderId) {
            try {
              const userEntity = await client.getEntity(senderId)
              if (userEntity && 'firstName' in userEntity) {
                const user = userEntity as Api.User
                if (user.bot) continue
                firstName = user.firstName
                lastName = user.lastName || undefined
                username = user.username || undefined
                phone = user.phone || undefined
              }
            } catch {
              if (chatIdStr) {
                try {
                  const peerEntity = await client.getEntity(chatIdStr)
                  if (peerEntity && 'firstName' in peerEntity && !(peerEntity as Api.User).bot) {
                    firstName = (peerEntity as Api.User).firstName
                    lastName = (peerEntity as Api.User).lastName || undefined
                    username = (peerEntity as Api.User).username || undefined
                    phone = (peerEntity as Api.User).phone || undefined
                  }
                } catch {
                  // ignore
                }
              }
            }
          }

          const rawText = (message as Api.Message).message ?? ''
          const text = formatTelegramEntitiesToMarkdown(rawText, (message as Api.Message).entities) || rawText
          await safeRedisPublish(
            publisher,
            telegramChannels.message,
            JSON.stringify({
              channelAccountId,
              workspaceId,
              chatId: chatIdStr,
              messageId: message.id,
              text,
              fromId: senderId,
              firstName,
              lastName,
              username,
              phone,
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
