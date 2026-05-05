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

function readPositiveIntegerEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim()
  if (!raw) return fallback
  const parsed = Number.parseInt(raw, 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

function readNonNegativeIntegerEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim()
  if (!raw) return fallback
  const parsed = Number.parseInt(raw, 10)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback
}

function isTransientRedisError(message: string): boolean {
  return /Command timed out|Socket timeout|ECONNRESET|ETIMEDOUT|EPIPE|Connection is closed/i.test(message)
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
  const commandTimeout = readPositiveIntegerEnv('REDIS_COMMAND_TIMEOUT_MS', 1500)
  const connectTimeout = readPositiveIntegerEnv('REDIS_CONNECT_TIMEOUT_MS', 5000)
  const maxRetriesPerRequest = process.env.REDIS_MAX_RETRIES_PER_REQUEST
    ? readPositiveIntegerEnv('REDIS_MAX_RETRIES_PER_REQUEST', 1)
    : REDIS.MAX_RETRIES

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
  let heartbeatTimer: NodeJS.Timeout | null = null
  const heartbeatIntervalMs = readNonNegativeIntegerEnv('REDIS_HEARTBEAT_INTERVAL_MS', 30000)

  const stopHeartbeat = () => {
    if (!heartbeatTimer) return
    clearInterval(heartbeatTimer)
    heartbeatTimer = null
  }

  const startHeartbeat = () => {
    if (heartbeatIntervalMs === 0 || heartbeatTimer) return
    heartbeatTimer = setInterval(() => {
      if (redis.status !== 'ready') return
      void redis.ping().catch((err: Error) => {
        logger.warn({ err, connectionName }, 'Redis heartbeat failed')
      })
    }, heartbeatIntervalMs)
    heartbeatTimer.unref()
  }

  // Create Redis instance
  const redis = new Redis(url, {
    tls: tlsConfig,
    maxRetriesPerRequest,
    lazyConnect,
    retryStrategy: retryStrategyFn,
    connectionName,
    commandTimeout,
    // Telegram bridge Redis connections are long-lived pub/sub/request-response
    // channels. They can be idle for minutes, so socket idle timeout must stay
    // disabled; commandTimeout is enough to bound individual Redis commands.
    enableOfflineQueue: false,
    enableReadyCheck: true,
    keepAlive: 30000,
    noDelay: true,
    connectTimeout,
    autoResubscribe: true,
  })

  // Event handlers
  redis.on('error', (err) => {
    const log = isTransientRedisError(err.message) ? logger.warn.bind(logger) : logger.error.bind(logger)
    log({ err, connectionName }, 'Redis connection error')
  })

  redis.on('close', () => {
    stopHeartbeat()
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

  redis.on('ready', () => {
    startHeartbeat()
  })

  redis.on('end', () => {
    stopHeartbeat()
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
