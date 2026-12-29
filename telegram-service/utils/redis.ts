import { Redis } from 'ioredis'
import { logger } from './logger'
import { trackRedisPublish } from './metrics'

const TELEGRAM_REDIS_PREFIX = process.env.TELEGRAM_REDIS_PREFIX ?? ''

export const withTelegramPrefix = (key: string) => `${TELEGRAM_REDIS_PREFIX}${key}`

export const telegramChannels = {
  send: withTelegramPrefix('telegram:send'),
  auth: withTelegramPrefix('telegram:auth'),
  syncHistory: withTelegramPrefix('telegram:sync-history'),
  getMe: withTelegramPrefix('telegram:get-me'),
  disconnect: withTelegramPrefix('telegram:disconnect'),
  downloadMedia: withTelegramPrefix('telegram:download-media'),
  downloadProfilePhoto: withTelegramPrefix('telegram:download-profile-photo'),
  activateClient: withTelegramPrefix('telegram:activate-client'),
  markRead: withTelegramPrefix('telegram:mark-read'),
  authResponse: withTelegramPrefix('telegram:auth-response'),
  sent: withTelegramPrefix('telegram:sent'),
  userInfo: withTelegramPrefix('telegram:user-info'),
  message: withTelegramPrefix('telegram:message'),
  syncComplete: withTelegramPrefix('telegram:sync-complete'),
  disconnectResponse: withTelegramPrefix('telegram:disconnect-response'),
  activateResponse: withTelegramPrefix('telegram:activate-response'),
  sessionTerminated: withTelegramPrefix('telegram:session-terminated'),
  validateChat: withTelegramPrefix('telegram:validate-chat'),
  validateResponse: (requestId: string) => withTelegramPrefix(`telegram:validate-response:${requestId}`),
  profilePhotoResponse: (requestId: string) => withTelegramPrefix(`telegram:profile-photo-response:${requestId}`),
  getPeerInfo: withTelegramPrefix('telegram:get-peer-info'),
  peerInfo: withTelegramPrefix('telegram:peer-info'),
}

export interface RedisClients {
  subscriber: Redis | null
  publisher: Redis | null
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

export function createRedisConnection(isSubscriber: boolean): Redis {
  const redisUrl = process.env.REDIS_URL
  if (!redisUrl) {
    throw new Error('REDIS_URL environment variable is not set')
  }

  const allowInsecureTls = process.env.REDIS_TLS_INSECURE === 'true'
  const commandTimeout = readPositiveIntegerEnv('REDIS_COMMAND_TIMEOUT_MS', 1500)
  const connectTimeout = readPositiveIntegerEnv('REDIS_CONNECT_TIMEOUT_MS', 5000)
  const maxRetriesPerRequest = isSubscriber
    ? null
    : readPositiveIntegerEnv('REDIS_MAX_RETRIES_PER_REQUEST', 1)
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
      void redis.ping().catch((error: Error) => {
        logger.warn(`Redis ${isSubscriber ? 'subscriber' : 'publisher'} heartbeat failed:`, error.message)
      })
    }, heartbeatIntervalMs)
    heartbeatTimer.unref()
  }

  const redis = new Redis(redisUrl, {
    tls: redisUrl.startsWith('rediss://')
      ? { rejectUnauthorized: !allowInsecureTls }
      : undefined,
    maxRetriesPerRequest,
    commandTimeout,
    // Pub/sub and long-lived publisher connections are expected to stay idle
    // between Telegram events. commandTimeout still bounds individual Redis
    // commands; socket idle timeout would incorrectly disconnect healthy
    // connections and make request/response waits time out.
    retryStrategy(times) {
      const delay = Math.min(250 * 2 ** Math.min(times, 7) + Math.floor(Math.random() * 250), 30000)
      return delay
    },
    reconnectOnError: (err) => {
      const targetError = 'READONLY'
      if (err.message.includes(targetError)) {
        return true
      }
      return false
    },
    enableReadyCheck: true,
    lazyConnect: false,
    keepAlive: 30000,
    noDelay: true,
    connectTimeout,
    autoResubscribe: true,
  })

  redis.on('error', (err) => {
    const message = err.message
    const log = isTransientRedisError(message) ? logger.warn : logger.error
    log(`Redis ${isSubscriber ? 'subscriber' : 'publisher'} error:`, message)
  })

  redis.on('connect', () => {
    if (!connectedAtLeastOnce || closeLogged || reconnectingLogged) {
      logger.info(`Redis ${isSubscriber ? 'subscriber' : 'publisher'} connected`)
    }
    connectedAtLeastOnce = true
    closeLogged = false
    reconnectingLogged = false
  })

  redis.on('ready', () => {
    startHeartbeat()
    logger.info(`Redis ${isSubscriber ? 'subscriber' : 'publisher'} ready`)
  })

  redis.on('close', () => {
    stopHeartbeat()
    if (closeLogged) return
    closeLogged = true
    logger.warn(`Redis ${isSubscriber ? 'subscriber' : 'publisher'} connection closed`)
  })

  redis.on('reconnecting', () => {
    if (reconnectingLogged) return
    reconnectingLogged = true
    logger.info(`Redis ${isSubscriber ? 'subscriber' : 'publisher'} reconnecting...`)
  })

  redis.on('end', () => {
    stopHeartbeat()
    closeLogged = false
    reconnectingLogged = false
    logger.warn(`Redis ${isSubscriber ? 'subscriber' : 'publisher'} connection ended`)
  })

  return redis
}

export function initRedis(): RedisClients {
  let subscriber: Redis | null = null
  let publisher: Redis | null = null

  try {
    subscriber = createRedisConnection(true)
    publisher = createRedisConnection(false)
  } catch (error) {
    logger.error('Failed to initialize Redis:', error)
    subscriber = null
    publisher = null
  }

  return { subscriber, publisher }
}

/**
 * - delivered: at least one subscriber received the message
 * - no_subscribers: Redis accepted it but nobody was subscribed (Pub/Sub drops it)
 * - failed: publisher missing or PUBLISH failed after retries
 */
export type RedisPublishOutcome = 'delivered' | 'no_subscribers' | 'failed'

export interface SafeRedisPublishOptions {
  /** Extra attempts after the first failed PUBLISH (default 2). */
  retries?: number
}

const PUBLISH_RETRY_BASE_DELAY_MS = 200

/**
 * Redis Pub/Sub is fire-and-forget: a failed PUBLISH (or one with zero subscribers) loses
 * the event. Transient failures are retried with a short backoff, every outcome is counted
 * in metrics and returned so callers (e.g. inbound message handlers) can schedule recovery.
 */
export async function safeRedisPublish(
  publisher: Redis | null,
  channel: string,
  message: string,
  options: SafeRedisPublishOptions = {}
): Promise<RedisPublishOutcome> {
  if (!publisher) {
    logger.warn(`Cannot publish to ${channel}: Publisher not connected`)
    trackRedisPublish('failed')
    return 'failed'
  }

  const retries = Math.max(0, options.retries ?? 2)
  let lastError: unknown = null

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const receivers = await publisher.publish(channel, message)
      const outcome: RedisPublishOutcome = receivers > 0 ? 'delivered' : 'no_subscribers'
      trackRedisPublish(outcome)
      if (outcome === 'no_subscribers') {
        logger.debug(`Published to ${channel} but no subscriber received it`)
      }
      return outcome
    } catch (error) {
      lastError = error
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, PUBLISH_RETRY_BASE_DELAY_MS * 2 ** attempt))
      }
    }
  }

  trackRedisPublish('failed')
  logger.error(`Failed to publish to ${channel} after ${retries + 1} attempt(s):`, lastError)
  return 'failed'
}
