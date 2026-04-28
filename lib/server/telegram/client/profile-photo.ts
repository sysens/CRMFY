/**
 * Telegram Profile Photo
 * 
 * User profile photo'sini olish funksiyalari
 */

import { getPublisher } from '../redis/publisher'
import { redis } from '../../redis'
import { TIMEOUT, CACHE_TTL } from '../config/constants'
import { TelegramConnectionError, TelegramTimeoutError } from '../errors/telegram-errors'
import { logger } from '../../logger'

const TELEGRAM_REDIS_PREFIX = process.env.TELEGRAM_REDIS_PREFIX ?? ''
const withTelegramPrefix = (key: string) => `${TELEGRAM_REDIS_PREFIX}${key}`

export interface ProfilePhotoResult {
  url?: string
  error?: string
}

export interface DownloadProfilePhotoOptions {
  timeoutMs?: number
  logTimeoutAsWarn?: boolean
}

const PROFILE_PHOTO_POLL_INTERVAL_MS = 500

/**
 * Download Profile Photo
 * 
 * Telegram user'ning profile photo'sini oladi
 * 
 * @param channelAccountId - Channel account ID
 * @param workspaceId - Workspace ID
 * @param userId - Telegram user ID
 * @returns Profile photo URL yoki error
 */
export async function downloadProfilePhoto(
  channelAccountId: string,
  workspaceId: string,
  userId: string,
  options: DownloadProfilePhotoOptions = {}
): Promise<ProfilePhotoResult> {
  const timeoutMs = options.timeoutMs ?? TIMEOUT.DEFAULT
  const pub = getPublisher()
  if (!pub) {
    throw new TelegramConnectionError('Redis publisher not available')
  }

  // Check cache first
  const cacheKey = withTelegramPrefix(`telegram:profile-photo:${workspaceId}:${channelAccountId}:${userId}`)
  try {
    const cached = await redis.get(cacheKey)
    if (cached && typeof cached === 'string') {
      const data = JSON.parse(cached) as ProfilePhotoResult
      logger.debug({ userId }, 'Profile photo cache hit')
      return data
    }
  } catch (error) {
    logger.warn({ err: error, userId }, 'Failed to read profile photo cache')
  }

  // Generate unique request ID
  const requestId = `photo-${Date.now()}-${Math.random().toString(36).slice(2)}`

  // Publish download request
  await pub.publish(
    withTelegramPrefix('telegram:download-profile-photo'),
    JSON.stringify({
      channelAccountId,
      workspaceId,
      userId,
      requestId,
    })
  )

  // Wait for response
  const responseKey = withTelegramPrefix(`telegram:profile-photo-response:${requestId}`)
  
  try {
    // Poll for response (Redis string, not pub/sub)
    const startTime = Date.now()
    while (Date.now() - startTime < timeoutMs) {
      const response = await redis.get(responseKey)
      if (response && typeof response === 'string') {
        const data = JSON.parse(response) as ProfilePhotoResult & { success?: boolean }
        
        // Cache result
        try {
          await redis.setex(cacheKey, CACHE_TTL.USER_INFO, JSON.stringify(data))
        } catch (error) {
          logger.warn({ err: error, userId }, 'Failed to cache profile photo')
        }

        // Delete response key
        await redis.del(responseKey)

        if (data.success && data.url) {
          return { url: data.url }
        } else {
          return { error: data.error || 'No profile photo' }
        }
      }

      // Wait 500ms before next poll
      await new Promise(resolve => setTimeout(resolve, PROFILE_PHOTO_POLL_INTERVAL_MS))
    }

    throw new TelegramTimeoutError('profile-photo', timeoutMs)
  } catch (error) {
    const isTimeout = error instanceof TelegramTimeoutError
    const logPayload = { err: error, userId, timeoutMs }
    if (isTimeout && options.logTimeoutAsWarn === false) {
      logger.debug(logPayload, 'Telegram profile photo skipped after hot-path timeout')
    } else {
      logger.warn(logPayload, 'Failed to download profile photo')
    }
    
    // Cleanup response key
    await redis.del(responseKey).catch(() => {})

    if (isTimeout) {
      return { error: 'Timeout waiting for profile photo' }
    }

    return { error: 'Failed to download profile photo' }
  }
}
