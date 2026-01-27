/**
 * Telegram Client Creator
 * 
 * Yangi Telegram client yaratish uchun Redis bridge
 */

import { getPublisher } from '../redis/publisher'
import { waitForResponse } from '../redis/subscriber'
import { telegramChannels } from '../config/channels'
import { TIMEOUT } from '../config/constants'
import { TelegramConnectionError, TelegramAuthError } from '../errors/telegram-errors'
import type { TelegramClientStub } from '../types'

/**
 * Create Telegram Client Configuration
 */
export interface CreateTelegramClientConfig {
  apiId: number
  apiHash: string
  phone: string
}

/**
 * Create Telegram Client
 * 
 * Mikroservisdagi create-client handler'ni chaqiradi
 * 
 * @param config - Client configuration
 * @returns Client stub with sessionId
 * @throws {TelegramConnectionError} Redis configured bo'lmasa
 * @throws {TelegramAuthError} Client yaratish muvaffaqiyatsiz bo'lsa
 */
export async function createTelegramClient(
  config: CreateTelegramClientConfig
): Promise<TelegramClientStub> {
  const pub = getPublisher()
  if (!pub) {
    throw new TelegramConnectionError()
  }

  // Generate unique session ID
  const sessionId = `auth-${config.phone}-${Date.now()}`

  // Publish create-client request
  await pub.publish(
    telegramChannels.auth,
    JSON.stringify({
      action: 'create-client',
      sessionId,
      phone: config.phone,
    })
  )

  // Wait for response
  const response = await waitForResponse(
    telegramChannels.authResponse,
    (data) => data.sessionId === sessionId && data.action === 'client-created',
    TIMEOUT.AUTH
  )

  if (!response.success) {
    throw new TelegramAuthError(
      response.error || 'Failed to create client',
      { sessionId, phone: config.phone }
    )
  }

  return {
    sessionId,
    phone: config.phone,
    sessionString: '',
  }
}
