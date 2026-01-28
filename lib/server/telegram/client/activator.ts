/**
 * Telegram Client Activator
 * 
 * Mavjud client'ni aktivlashtirish
 */

import { getPublisher } from '../redis/publisher'
import { waitForResponse } from '../redis/subscriber'
import { telegramChannels } from '../config/channels'
import { TIMEOUT } from '../config/constants'
import { TelegramConnectionError, TelegramAuthError } from '../errors/telegram-errors'
import { getMe } from './info'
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
  console.log(`requestId: ${requestId}`)
  // Publish activate-client request
  await pub.publish(
    telegramChannels.activateClient,
    JSON.stringify({
      channelAccountId,
      requestId,
    })
  )
  // Wait for response
  const response = await waitForResponse(
    telegramChannels.activateResponse,
    (data) => data.requestId === requestId,
    TIMEOUT.AUTH
  )

  console.log("response: " + response)


  if (!response.success) {
    console.log("RESPONSE ERROR: "+ response)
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
