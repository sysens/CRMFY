/**
 * Telegram Message Subscriber
 * 
 * Kiruvchi xabarlar va session events uchun subscriber
 */

import type { Redis } from 'ioredis'
import { logger } from '../../logger'
import { createRedisConnection, getRedisUrl } from '../redis/connection'
import { telegramChannels } from '../config/channels'
import { handleIncomingTelegramMessage } from '../messaging/receiver'
import { handleSessionTerminated } from '../session/terminator'
import type { IncomingTelegramMessage, SessionTerminatedEvent } from '../types'

let messageSubscriber: Redis | null = null

/**
 * Start Message Subscriber
 * 
 * Kiruvchi xabarlar va session events uchun alohida subscriber
 */
export async function startMessageSubscriber(): Promise<void> {
  // Prevent duplicate subscribers
  if (messageSubscriber) {
    logger.debug('Message subscriber already running')
    return
  }

  const url = getRedisUrl()
  if (!url) {
    logger.warn('Redis not configured, skipping message subscriber')
    return
  }

  try {
    // Create dedicated subscriber for messages
    messageSubscriber = createRedisConnection(url, {
      lazyConnect: true,
      connectionName: 'telegram-message-subscriber',
    })

    await messageSubscriber.connect()

    // Subscribe to message and session channels
    await messageSubscriber.subscribe(
      telegramChannels.message,
      telegramChannels.sessionTerminated
    )

    // Message handler
    const messageHandler = async (channel: string, message: string) => {
      try {
        if (channel === telegramChannels.sessionTerminated) {
          const data = JSON.parse(message) as SessionTerminatedEvent
          await handleSessionTerminated(data)
          return
        }

        if (channel === telegramChannels.message) {
          const data = JSON.parse(message) as IncomingTelegramMessage
          await handleIncomingTelegramMessage(data)
          return
        }
      } catch (error) {
        logger.error({ err: error, channel }, 'Failed to process telegram message')
      }
    }

    // Remove any existing handlers before adding new one
    messageSubscriber.removeAllListeners('message')
    messageSubscriber.on('message', messageHandler)

    logger.info('Telegram message subscriber started')
  } catch (error) {
    logger.warn({ err: error }, 'Failed to start telegram message subscriber')
    messageSubscriber = null
  }
}

/**
 * Stop Message Subscriber
 */
export async function stopMessageSubscriber(): Promise<void> {
  if (messageSubscriber) {
    await messageSubscriber.quit()
    messageSubscriber = null
    logger.info('Telegram message subscriber stopped')
  }
}

/**
 * Check if message subscriber is running
 */
export function isMessageSubscriberRunning(): boolean {
  return messageSubscriber?.status === 'ready'
}
