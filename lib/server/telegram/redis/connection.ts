/**
 * Redis Connection Factory
 * 
 * Redis connection yaratish uchun reusable factory
 */

import { Redis } from 'ioredis'
import { logger } from '../../logger'
import { REDIS } from '../config/constants'

/**
 * Redis Connection Options
 */
export interface RedisConnectionOptions {
  /** Lazy connect - connect() chaqirilganda ulanadi */
  lazyConnect?: boolean
  
  /** Retry strategy - qayta urinish strategiyasi */
  retryStrategy?: boolean
  
  /** Connection name - debugging uchun */
  connectionName?: string
}

/**
 * Create Redis Connection
 * 
 * @param url - Redis URL
 * @param options - Connection options
 * @returns Redis instance
 */
export function createRedisConnection(
  url: string,
  options: RedisConnectionOptions = {}
): Redis {
  const {
    lazyConnect = false,
    retryStrategy = false,
    connectionName = 'telegram',
  } = options

  // TLS configuration
  const useTls = url.includes('upstash.io') || url.startsWith('rediss://')
  const allowInsecureTls = process.env.REDIS_TLS_INSECURE === 'true'
  const tlsConfig = useTls ? { rejectUnauthorized: !allowInsecureTls } : undefined

  // Retry strategy
  const retryStrategyFn = retryStrategy
    ? (times: number) => {
        if (times > REDIS.CONNECTION_RETRY_LIMIT) {
          logger.warn({ times, connectionName }, 'Redis retry limit reached')
          return null
        }
        const delay = Math.min(times * 100, 3000)
        logger.debug({ times, delay, connectionName }, 'Redis retrying connection')
        return delay
      }
    : undefined

  // Create Redis instance
  const redis = new Redis(url, {
    tls: tlsConfig,
    maxRetriesPerRequest: REDIS.MAX_RETRIES,
    lazyConnect,
    retryStrategy: retryStrategyFn,
    connectionName,
  })

  // Event handlers
  redis.on('error', (err) => {
    logger.error({ err, connectionName }, 'Redis connection error')
  })

  redis.on('close', () => {
    logger.warn({ connectionName }, 'Redis connection closed')
  })

  redis.on('reconnecting', () => {
    logger.info({ connectionName }, 'Redis reconnecting...')
  })

  redis.on('connect', () => {
    logger.info({ connectionName }, 'Redis connected')
  })

  return redis
}

/**
 * Get Redis URL from environment
 */
export function getRedisUrl(): string | null {
  return process.env.REDIS_URL || null
}

/**
 * Check if Redis is configured
 */
export function isRedisConfigured(): boolean {
  return !!getRedisUrl()
}
