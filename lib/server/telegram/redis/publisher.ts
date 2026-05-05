/**
 * Redis Publisher
 * 
 * Telegram uchun Redis publisher management
 */

import type { Redis } from 'ioredis'
import { createRedisConnection, getRedisUrl } from './connection'
import { TelegramConnectionError } from '../errors/telegram-errors'
import { logger } from '../../logger'

let publisher: Redis | null = null
let publisherReadyPromise: Promise<Redis> | null = null

function readPositiveIntegerEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim()
  if (!raw) return fallback
  const parsed = Number.parseInt(raw, 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

function waitForRedisReady(client: Redis, timeoutMs: number): Promise<void> {
  if (client.status === 'ready') {
    return Promise.resolve()
  }

  return new Promise((resolve, reject) => {
    let timeoutId: NodeJS.Timeout | null = null

    const cleanup = () => {
      if (timeoutId) {
        clearTimeout(timeoutId)
        timeoutId = null
      }
      client.off('ready', handleReady)
      client.off('end', handleEnd)
    }

    const handleReady = () => {
      cleanup()
      resolve()
    }

    const handleEnd = () => {
      cleanup()
      reject(new TelegramConnectionError('Redis publisher connection ended before ready'))
    }

    timeoutId = setTimeout(() => {
      cleanup()
      reject(new TelegramConnectionError(`Redis publisher was not ready after ${timeoutMs}ms`))
    }, timeoutMs)

    client.once('ready', handleReady)
    client.once('end', handleEnd)
  })
}

/**
 * Get Redis Publisher
 * 
 * Singleton pattern - bitta publisher instance
 * 
 * @returns Redis publisher instance
 * @throws {TelegramConnectionError} Redis configured bo'lmasa
 */
export function getPublisher(): Redis {
  if (!publisher || publisher.status === "end") {
    const url = getRedisUrl()
    if (!url) {
      throw new TelegramConnectionError('Redis URL not configured')
    }

    publisher = createRedisConnection(url, {
      lazyConnect: true,
      connectionName: 'telegram-publisher',
    })
  }

  return publisher
}

/**
 * Publisher'ni buyruq yuborishdan oldin `ready` holatiga olib keladi.
 *
 * `enableOfflineQueue=false` bo'lgani uchun Redis hali tayyor bo'lmasdan
 * `publish()` chaqirish buyruqni darhol xato qiladi. Shu guard barcha
 * Telegram publish pathlarida bitta single-flight readiness kutishni beradi.
 */
export async function getReadyPublisher(): Promise<Redis> {
  const currentPublisher = getPublisher()
  if (currentPublisher.status === 'ready') {
    return currentPublisher
  }

  if (publisherReadyPromise) {
    return publisherReadyPromise
  }

  publisherReadyPromise = (async () => {
    const readyTimeoutMs = readPositiveIntegerEnv('REDIS_CONNECT_TIMEOUT_MS', 5000)
    try {
      if (currentPublisher.status === 'wait') {
        await currentPublisher.connect()
      }
      await waitForRedisReady(currentPublisher, readyTimeoutMs)
      return currentPublisher
    } catch (error) {
      logger.warn({ err: error, status: currentPublisher.status }, 'Redis publisher was not ready for Telegram publish')
      throw error
    } finally {
      publisherReadyPromise = null
    }
  })()

  return publisherReadyPromise
}

/**
 * Close publisher connection
 */
export async function closePublisher(): Promise<void> {
  if (publisher) {
    await publisher.quit()
    publisher = null
  }
}

/**
 * Check if publisher is connected
 */
export function isPublisherConnected(): boolean {
  return publisher?.status === 'ready'
}
