/**
 * Telegram Redis Connection Factory
 * Centralized Redis subscriber creation
 */

import { Redis } from "ioredis"
import { logger } from "./logger"

export interface RedisSubscriberOptions {
  channels: string[]
  onMessage?: (channel: string, message: string) => void
  onError?: (error: Error) => void
  onReconnect?: () => void
  onConnect?: () => void
  onClose?: () => void
}

/**
 * Create a Redis subscriber with standard configuration
 */
export async function createTelegramSubscriber(
  options: RedisSubscriberOptions
): Promise<Redis> {
  const REDIS_URL = process.env.REDIS_URL
  if (!REDIS_URL) {
    throw new Error("Redis not configured")
  }

  const allowInsecureTls = process.env.REDIS_TLS_INSECURE === "true"
  const subscriber = new Redis(REDIS_URL, {
    tls: REDIS_URL.includes('upstash.io') || REDIS_URL.startsWith('rediss://')
      ? { rejectUnauthorized: !allowInsecureTls }
      : undefined,
    maxRetriesPerRequest: 3,
    retryStrategy: (times) => {
      if (times > 3) return null
      return Math.min(times * 100, 3000)
    },
    lazyConnect: true,
  })

  // Event handlers
  subscriber.on('error', (err) => {
    logger.error({ err }, 'Telegram subscriber error')
    options.onError?.(err)
  })
  
  subscriber.on('close', () => {
    logger.warn('Telegram subscriber connection closed')
    options.onClose?.()
  })
  
  subscriber.on('reconnecting', () => {
    logger.info('Telegram subscriber reconnecting...')
    options.onReconnect?.()
  })
  
  subscriber.on('connect', () => {
    logger.info('Telegram subscriber connected')
    options.onConnect?.()
  })

  if (options.onMessage) {
    subscriber.on('message', options.onMessage)
  }

  await subscriber.connect()
  await subscriber.subscribe(...options.channels)
  
  return subscriber
}

/**
 * Create a Redis publisher with standard configuration
 */
export function createTelegramPublisher(): Redis {
  const REDIS_URL = process.env.REDIS_URL
  if (!REDIS_URL) {
    throw new Error("Redis not configured")
  }

  const allowInsecureTls = process.env.REDIS_TLS_INSECURE === "true"
  return new Redis(REDIS_URL, {
    tls: REDIS_URL.includes('upstash.io') || REDIS_URL.startsWith('rediss://')
      ? { rejectUnauthorized: !allowInsecureTls }
      : undefined,
    maxRetriesPerRequest: 3,
  })
}

/**
 * Get Redis connection options
 */
export function getRedisOptions() {
  const REDIS_URL = process.env.REDIS_URL
  if (!REDIS_URL) {
    throw new Error("Redis not configured")
  }

  const allowInsecureTls = process.env.REDIS_TLS_INSECURE === "true"
  return {
    tls: REDIS_URL.includes('upstash.io') || REDIS_URL.startsWith('rediss://')
      ? { rejectUnauthorized: !allowInsecureTls }
      : undefined,
    maxRetriesPerRequest: 3,
  }
}
