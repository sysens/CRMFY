import { Redis } from 'ioredis'
import { logger } from './logger'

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
}

export interface RedisClients {
  subscriber: Redis | null
  publisher: Redis | null
}

export function createRedisConnection(isSubscriber: boolean): Redis {
  const redisUrl = process.env.REDIS_URL
  if (!redisUrl) {
    throw new Error('REDIS_URL environment variable is not set')
  }

  const allowInsecureTls = process.env.REDIS_TLS_INSECURE === 'true'
  const redis = new Redis(redisUrl, {
    tls: redisUrl.includes('upstash.io') || redisUrl.startsWith('rediss://')
      ? { rejectUnauthorized: !allowInsecureTls }
      : undefined,
    maxRetriesPerRequest: 3,
    retryStrategy(times) {
      if (times > 10) {
        logger.error(`Redis ${isSubscriber ? 'subscriber' : 'publisher'} max retries reached`)
        return null
      }
      const delay = Math.min(times * 100, 3000)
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
  })

  redis.on('error', (err) => {
    logger.error(`Redis ${isSubscriber ? 'subscriber' : 'publisher'} error:`, err.message)
  })

  redis.on('connect', () => {
    logger.info(`Redis ${isSubscriber ? 'subscriber' : 'publisher'} connected`)
  })

  redis.on('ready', () => {
    logger.info(`Redis ${isSubscriber ? 'subscriber' : 'publisher'} ready`)
  })

  redis.on('close', () => {
    logger.warn(`Redis ${isSubscriber ? 'subscriber' : 'publisher'} connection closed`)
  })

  redis.on('reconnecting', () => {
    logger.info(`Redis ${isSubscriber ? 'subscriber' : 'publisher'} reconnecting...`)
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

export async function safeRedisPublish(
  publisher: Redis | null,
  channel: string,
  message: string
) {
  if (publisher) {
    try {
      await publisher.publish(channel, message)
    } catch (error) {
      logger.error(`Failed to publish to ${channel}:`, error)
    }
  } else {
    logger.warn(`Cannot publish to ${channel}: Publisher not connected`)
  }
}
