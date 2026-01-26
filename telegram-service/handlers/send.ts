import { prisma } from '../config'
import { logger } from '../utils/logger'
import { safeRedisPublish, telegramChannels } from '../utils/redis'
import { activeClients, healthCheckIntervals } from '../state'
import { SendMessageData } from '../utils/types'
import { isAuthError, normalizeChatId } from '../utils/utils'
import { updateActivity } from '../utils/connection-manager'
import { trackMessageSent } from '../utils/metrics'
import type { Redis } from 'ioredis'

async function markClientDisconnected(channelAccountId: string) {
  await prisma.channelAccount
    .update({
      where: { id: channelAccountId },
      data: { status: 'disconnected' },
    })
    .catch((err) => logger.error('Failed to update account status:', err))

  await prisma.telegramSession
    .update({
      where: { channelAccountId },
      data: { status: 'disconnected' },
    })
    .catch((err) => logger.error('Failed to update session status:', err))

  activeClients.delete(channelAccountId)

  const interval = healthCheckIntervals.get(channelAccountId)
  if (interval) {
    clearInterval(interval)
    healthCheckIntervals.delete(channelAccountId)
  }
}

export async function handleSendMessage(publisher: Redis | null, data: SendMessageData) {
  const { channelAccountId, chatId, text, messageId, media } = data

  // ✅ Update activity
  updateActivity(channelAccountId)

  try {
    if (!chatId || (typeof chatId !== 'string' && typeof chatId !== 'number')) {
      throw new Error(`Invalid chatId: ${chatId}`)
    }

    if (!media && (!text || typeof text !== 'string' || text.trim().length === 0)) {
      throw new Error('Message text is required for text messages')
    }

    const MAX_TELEGRAM_MESSAGE_LENGTH = 4096
    if (text && text.length > MAX_TELEGRAM_MESSAGE_LENGTH) {
      throw new Error(`Message text too long: ${text.length} characters (max ${MAX_TELEGRAM_MESSAGE_LENGTH})`)
    }

    const client = activeClients.get(channelAccountId)
    if (!client) {
      throw new Error(`Client not found: ${channelAccountId}`)
    }

    if (!client.connected) {
      logger.warn(`Client ${channelAccountId} not connected, attempting reconnect...`)
      try {
        await client.connect()
      } catch (error) {
        throw new Error(`Failed to connect client: ${error instanceof Error ? error.message : 'Unknown error'}`)
      }
    }

    const normalizedChatId = normalizeChatId(chatId)

    let result
    if (media) {
      result = await client.sendFile(normalizedChatId, {
        file: media.url,
        caption: text,
      })
    } else {
      result = await client.sendMessage(normalizedChatId, { message: text })
    }

    await safeRedisPublish(
      publisher,
      telegramChannels.sent,
      JSON.stringify({
        messageId,
        success: true,
        externalMessageId: result.id,
        timestamp: Date.now(),
      })
    )

    // ✅ Track success metrics
    trackMessageSent(true)

    logger.info(`Message sent: ${channelAccountId} -> ${chatId} (externalId: ${result.id})`)
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error'
    logger.error(`Failed to send message ${channelAccountId} -> ${chatId}:`, errorMessage)

    if (isAuthError(error)) {
      logger.warn(`Auth error for ${channelAccountId}, marking as disconnected`)
      await markClientDisconnected(channelAccountId)
    }

    // ✅ Convert to safe error message
    const { toSafeError } = await import('../utils/error-handler')
    const safeError = toSafeError(error)

    // ✅ Track failure metrics
    trackMessageSent(false)

    await safeRedisPublish(
      publisher,
      telegramChannels.sent,
      JSON.stringify({
        messageId,
        success: false,
        error: safeError.message,
        code: safeError.code,
        timestamp: Date.now(),
      })
    )
  }
}
