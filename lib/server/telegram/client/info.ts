/**
 * Telegram Client Info
 * 
 * Client ma'lumotlarini olish
 */

import { getPublisher } from '../redis/publisher'
import { waitForResponse } from '../redis/subscriber'
import { telegramChannels } from '../config/channels'
import { TIMEOUT } from '../config/constants'
import { TelegramConnectionError, TelegramAuthError } from '../errors/telegram-errors'
import { userInfoCache } from '../../multi-level-cache'
import type { TelegramUserInfo, TelegramClientStub } from '../types'

/**
 * Get User Info
 * 
 * User ma'lumotlarini oladi (cache bilan)
 * 
 * @param arg - Channel account ID yoki client stub
 * @returns User info or null
 * @throws {TelegramConnectionError} Redis configured bo'lmasa
 * @throws {TelegramAuthError} Ma'lumot olish muvaffaqiyatsiz bo'lsa
 */
export async function getMe(
  arg: string | TelegramClientStub
): Promise<TelegramUserInfo | null> {
  // If client stub provided, return mock user info
  if (typeof arg !== 'string') {
    return {
      id: 'unknown',
      username: '',
      firstName: 'Telegram User',
      lastName: '',
      phone: arg.phone || '',
    }
  }

  const channelAccountId = arg

  // Check multi-level cache (L1 Memory → L2 Redis)
  const cached = await userInfoCache.get(channelAccountId)
  if (cached) {
    return cached
  }

  // Cache miss - fetch from microservice
  const pub = getPublisher()
  if (!pub) {
    throw new TelegramConnectionError()
  }

  // Generate unique request ID
  const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2)}`

  // Publish get-me request
  await pub.publish(
    telegramChannels.getMe,
    JSON.stringify({
      channelAccountId,
      requestId,
    })
  )

  // Wait for response
  const response = await waitForResponse(
    telegramChannels.userInfo,
    (data) => data.requestId === requestId,
    TIMEOUT.USER_INFO
  )

  if (!response.success) {
    throw new TelegramAuthError(
      response.error || 'Failed to get user info',
      { channelAccountId, requestId }
    )
  }

  // Store in multi-level cache
  if (response.user) {
    await userInfoCache.set(channelAccountId, response.user)
  }

  return response.user ?? null
}
