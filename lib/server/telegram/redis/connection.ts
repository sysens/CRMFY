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
    retryStrategy = true,
    connectionName = 'telegram',
  } = options

  // TLS configuration
  const useTls = url.startsWith('rediss://')
  const allowInsecureTls = process.env.REDIS_TLS_INSECURE === 'true'
  const tlsConfig = useTls ? { rejectUnauthorized: !allowInsecureTls } : undefined

  // Retry strategy
  const retryStrategyFn = retryStrategy
    ? (times: number) => {
        if (times === REDIS.CONNECTION_RETRY_LIMIT + 1 || times % 10 === 0) {
          logger.warn({ times, connectionName }, 'Redis retrying after repeated failures')
        }
        const exponentialDelay = Math.min(250 * 2 ** Math.min(times, 7), 30000)
        const delay = Math.min(exponentialDelay + Math.floor(Math.random() * 250), 30000)
        if (times <= 3 || times % 10 === 0) {
          logger.debug({ times, delay, connectionName }, 'Redis retrying connection')
        }
        return delay
      }
    : undefined

  let closeLogged = false
  let reconnectingLogged = false
  let connectedAtLeastOnce = false

  // Create Redis instance
  const redis = new Redis(url, {
    tls: tlsConfig,
    maxRetriesPerRequest: REDIS.MAX_RETRIES,
    lazyConnect,
    retryStrategy: retryStrategyFn,
    connectionName,
    enableReadyCheck: true,
    keepAlive: 30000,
    noDelay: true,
    connectTimeout: 10000,
    autoResubscribe: true,
  })

  // Event handlers
  redis.on('error', (err) => {
    logger.error({ err, connectionName }, 'Redis connection error')
  })

  redis.on('close', () => {
    if (closeLogged) return
    closeLogged = true
    logger.warn({ connectionName }, 'Redis connection closed')
  })

  redis.on('reconnecting', () => {
    if (reconnectingLogged) return
    reconnectingLogged = true
    logger.info({ connectionName }, 'Redis reconnecting...')
  })

  redis.on('connect', () => {
    if (!connectedAtLeastOnce || closeLogged || reconnectingLogged) {
      logger.info({ connectionName }, 'Redis connected')
    }
    connectedAtLeastOnce = true
    closeLogged = false
    reconnectingLogged = false
  })

  redis.on('end', () => {
    closeLogged = false
    reconnectingLogged = false
    logger.warn({ connectionName }, 'Redis connection ended')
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
