/**
 * Telegram Client Info
 * 
 * Client ma'lumotlarini olish
 */

import { getPublisher } from '../redis/publisher'
import { createResponseWait } from '../redis/subscriber'
import { telegramChannels } from '../config/channels'
import { TIMEOUT } from '../config/constants'
import { TelegramConnectionError, TelegramAuthError } from '../errors/telegram-errors'
import { logger } from '../../logger'
import type { TelegramUserInfo, TelegramClientStub } from '../types'

/**
 * Get User Info
 * 
 * User ma'lumotlarini oladi (live, cache'siz)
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

  const pub = getPublisher()
  if (!pub) {
    logger.warn({ channelAccountId }, '[getMe] Redis publisher yo‘q – REDIS_URL/ulanish tekshirilsin')
    throw new TelegramConnectionError()
  }

  const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2)}`
  const responseWait = await createResponseWait(
    telegramChannels.userInfo,
    (data) => data.requestId === requestId,
    TIMEOUT.USER_INFO
  )
  logger.info(
    { channelAccountId, requestId, publishChannel: telegramChannels.getMe, listenChannel: telegramChannels.userInfo, timeoutMs: TIMEOUT.USER_INFO },
    '[getMe] Redis ga publish qilinmoqda – telegram-service dan javob kutiladi',
  )

  try {
    await pub.publish(
      telegramChannels.getMe,
      JSON.stringify({
        channelAccountId,
        requestId,
      })
    )
  } catch (error) {
    await responseWait.cancel()
    throw error
  }

  logger.info({ channelAccountId, requestId, channel: telegramChannels.userInfo }, '[getMe] Javob kutilmoqda (timeout ' + TIMEOUT.USER_INFO + 'ms)')
  const responseResult = await responseWait.result
  if (!responseResult.ok) {
    logger.warn(
      { channelAccountId, requestId, channel: telegramChannels.userInfo, timeoutMs: TIMEOUT.USER_INFO },
      '[getMe] telegram-service javobi timeout bo‘ldi'
    )
    throw responseResult.error
  }

  const response = responseResult.response

  if (!response.success) {
    logger.warn({ channelAccountId, requestId, error: response.error }, '[getMe] telegram-service javobida success=false')
    throw new TelegramAuthError(
      response.error || 'Failed to get user info',
      { channelAccountId, requestId }
    )
  }

  logger.info({ channelAccountId, requestId }, '[getMe] Javob olindi – real-time ma\'lumotlar muvaffaqiyatli')

  return response.user ?? null
}
