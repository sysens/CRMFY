/**
 * Telegram Client Activator
 * 
 * Mavjud client'ni aktivlashtirish
 */

import { getPublisher } from '../redis/publisher'
import { createResponseWait } from '../redis/subscriber'
import { telegramChannels } from '../config/channels'
import { TIMEOUT } from '../config/constants'
import { TelegramConnectionError, TelegramAuthError } from '../errors/telegram-errors'
import { getMe } from './info'
import { logger } from '../../logger'
import type { TelegramUserInfo } from '../types'

/**
 * Activate Telegram Client
 * 
 * Mavjud channel account uchun client'ni aktivlashtiradi
 * 
 * @param channelAccountId - Channel account ID
 * @returns User info or null
 * @throws {TelegramConnectionError} Redis configured bo'lmasa
 * @throws {TelegramAuthError} Activation muvaffaqiyatsiz bo'lsa
 */
export async function activateTelegramClient(
  channelAccountId: string
): Promise<TelegramUserInfo | null> {
  const pub = getPublisher()
  if (!pub) {
    throw new TelegramConnectionError()
  }

  // Generate unique request ID
  const requestId = `activate-${Date.now()}-${Math.random().toString(36).slice(2)}`
  const responseWait = await createResponseWait(
    telegramChannels.activateResponse,
    (data) => data.requestId === requestId,
    TIMEOUT.AUTH
  )
  // Publish activate-client request
  try {
    await pub.publish(
      telegramChannels.activateClient,
      JSON.stringify({
        channelAccountId,
        requestId,
      })
    )
  } catch (error) {
    await responseWait.cancel()
    throw error
  }
  // Wait for response
  const response = await responseWait.promise

  if (!response.success) {
    logger.warn({ channelAccountId, requestId, response }, 'Telegram activate response returned success=false')
    throw new TelegramAuthError(
      response.error || 'Failed to activate client',
      { channelAccountId, requestId }
    )
  }

  if (response.user) {
    return response.user
  }

  return await getMe(channelAccountId)
}
