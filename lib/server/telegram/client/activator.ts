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

const ACTIVATION_IN_PROGRESS_ERROR = 'Activation already in progress'

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

async function waitForBackgroundActivation(channelAccountId: string): Promise<TelegramUserInfo | null> {
  const retryDelaysMs = [250, 500, 1000]

  for (const delayMs of retryDelaysMs) {
    await sleep(delayMs)
    try {
      return await getMe(channelAccountId)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (message.includes('Client not found') || message.includes(ACTIVATION_IN_PROGRESS_ERROR)) {
        continue
      }
      throw error
    }
  }

  throw new TelegramAuthError(ACTIVATION_IN_PROGRESS_ERROR, { channelAccountId })
}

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
  const responseResult = await responseWait.result
  if (!responseResult.ok) {
    logger.warn(
      { channelAccountId, requestId, timeoutMs: TIMEOUT.AUTH },
      'Telegram activate response timed out'
    )
    throw responseResult.error
  }

  const response = responseResult.response

  if (!response.success) {
    if (response.error === ACTIVATION_IN_PROGRESS_ERROR) {
      return await waitForBackgroundActivation(channelAccountId)
    }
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
