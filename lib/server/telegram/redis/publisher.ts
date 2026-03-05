/**
 * Redis Publisher
 * 
 * Telegram uchun Redis publisher management
 */

import type { Redis } from 'ioredis'
import { createRedisConnection, getRedisUrl } from './connection'
import { TelegramConnectionError } from '../errors/telegram-errors'

let publisher: Redis | null = null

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
      connectionName: 'telegram-publisher',
    })
  }

  return publisher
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
