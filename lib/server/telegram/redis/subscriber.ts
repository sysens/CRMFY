/**
 * Redis Subscriber
 * 
 * Telegram uchun Redis subscriber management
 */

import type { Redis } from 'ioredis'
import { logger } from '../../logger'
import { createRedisConnection, getRedisUrl } from './connection'
import { TelegramConnectionError, TelegramTimeoutError } from '../errors/telegram-errors'
import { TIMEOUT } from '../config/constants'
import type { TelegramResponse, TelegramResponseFilter } from '../types'

let subscriber: Redis | null = null
let subscriberInitializing: Promise<Redis | null> | null = null

/**
 * Ensure Subscriber is Connected
 * 
 * Singleton pattern with promise caching to prevent duplicate connections
 * 
 * @returns Redis subscriber instance or null
 */
export async function ensureSubscriber(): Promise<Redis | null> {
  // Return cached promise if initialization in progress
  if (subscriberInitializing) {
    return subscriberInitializing
  }

  // Return existing subscriber if already connected
  if (subscriber) {
    return subscriber
  }

  // Check if Redis is configured
  const url = getRedisUrl()
  if (!url) {
    return null
  }

  // Start initialization
  subscriberInitializing = (async () => {
    try {
      const newSubscriber = createRedisConnection(url, {
        lazyConnect: true,
        retryStrategy: true,
        connectionName: 'telegram-subscriber',
      })

      await newSubscriber.connect()

      subscriber = newSubscriber
      return subscriber
    } catch (error) {
      logger.warn({ err: error }, 'Failed to connect Redis subscriber for Telegram')
      subscriber = null
      return null
    } finally {
      subscriberInitializing = null
    }
  })()

  return subscriberInitializing
}

/**
 * Subscribe to Channels
 * 
 * @param channels - Channel names to subscribe
 */
export async function subscribeToChannels(channels: string[]): Promise<void> {
  const sub = await ensureSubscriber()
  if (!sub) {
    throw new TelegramConnectionError('Redis subscriber not available')
  }

  await sub.subscribe(...channels)
  logger.info({ channels, count: channels.length }, 'Subscribed to Telegram channels')
}

/**
 * Wait for Response from Redis Channel
 * 
 * @param channel - Channel to listen on
 * @param filter - Filter function to match response
 * @param timeoutMs - Timeout in milliseconds
 * @returns Matched response
 * @throws {TelegramTimeoutError} Timeout bo'lsa
 */
export async function waitForResponse(
  channel: string,
  filter: TelegramResponseFilter,
  timeoutMs: number = TIMEOUT.DEFAULT
): Promise<TelegramResponse> {
  const sub = await ensureSubscriber()
  if (!sub) {
    throw new TelegramConnectionError('Redis subscriber not available')
  }

  logger.info({ channel, timeoutMs }, '[Telegram Redis] waitForResponse boshlandi – channel=' + channel)

  try {
    await sub.subscribe(channel)
    logger.info({ channel }, '[Telegram Redis] Kanalga obuna bo‘ldi – javob kutilmoqda')
  } catch (error) {
    logger.error({ err: error, channel }, '[Telegram Redis] Kanalga obuna bo‘lish xato – Redis/prefix tekshirilsin')
    throw new TelegramConnectionError(`Failed to subscribe to ${channel}`)
  }

  return new Promise((resolve, reject) => {
    let isResolved = false
    let handler: ((ch: string, message: string) => void) | null = null
    let timeoutId: NodeJS.Timeout | null = null

    const cleanup = async () => {
      if (timeoutId) {
        clearTimeout(timeoutId)
        timeoutId = null
      }
      if (handler) {
        try {
          sub.removeListener('message', handler)
          handler = null
        } catch (error) {
          logger.warn({ err: error }, 'Failed to remove listener')
        }
      }
      // Unsubscribe after we're done
      try {
        await sub.unsubscribe(channel)
      } catch (error) {
        logger.warn({ err: error, channel }, 'Failed to unsubscribe from channel')
      }
    }

    // Timeout handler
    timeoutId = setTimeout(async () => {
      if (!isResolved) {
        isResolved = true
        await cleanup()
        logger.error(
          { channel, timeoutMs },
          '[Telegram Redis] Timeout – javob kelmadi. Sabab: telegram-service javob yubormadi yoki TELEGRAM_REDIS_PREFIX Railway va Render da bir xil emas. channel=' + channel,
        )
        reject(new TelegramTimeoutError(channel, timeoutMs))
      }
    }, timeoutMs)

    // Message handler
    handler = (ch: string, message: string) => {
      logger.info({ ch, channel, messageLength: message.length }, '[Telegram Redis] Kanaldan xabar keldi')
      if (isResolved) return

      if (ch === channel) {
        try {
          const data = JSON.parse(message) as TelegramResponse
          if (filter(data)) {
            logger.info({ channel, requestId: (data as { requestId?: string }).requestId }, '[Telegram Redis] Filter mos keldi – javob qaytarilmoqda')
            isResolved = true
            cleanup()
            resolve(data)
          } else {
            logger.debug({ channel, data }, '[DEBUG] Filter not matched')
          }
        } catch (error) {
          logger.warn({ err: error, channel }, 'Failed to parse Telegram response')
        }
      }
    }

    try {
      sub.on('message', handler)
    } catch (error) {
      cleanup()
      reject(
        new Error(
          `Failed to set up message listener: ${
            error instanceof Error ? error.message : 'Unknown error'
          }`
        )
      )
    }
  })
}

/**
 * Close subscriber connection
 */
export async function closeSubscriber(): Promise<void> {
  if (subscriber) {
    await subscriber.quit()
    subscriber = null
  }
}

/**
 * Check if subscriber is connected
 */
export function isSubscriberConnected(): boolean {
  return subscriber?.status === 'ready'
}
