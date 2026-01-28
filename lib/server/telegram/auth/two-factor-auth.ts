/**
 * Telegram Two-Factor Authentication
 * 
 * 2FA (Two-Factor Authentication) uchun funksiyalar
 */

import { getPublisher } from '../redis/publisher'
import { waitForResponse } from '../redis/subscriber'
import { telegramChannels } from '../config/channels'
import { TIMEOUT } from '../config/constants'
import { TelegramConnectionError, TelegramAuthError } from '../errors/telegram-errors'
import type { TelegramClientStub, TelegramUserInfo } from '../types'

/**
 * Sign In with 2FA Password
 * 
 * Ikki bosqichli parol bilan login qiladi
 * 
 * @param client - Client stub
 * @param password - 2FA password
 * @returns User info
 * @throws {TelegramConnectionError} Redis configured bo'lmasa
 * @throws {TelegramAuthError} Login muvaffaqiyatsiz bo'lsa
 */
export async function signInWith2FA(
  client: TelegramClientStub,
  password: string
): Promise<TelegramUserInfo> {
  const pub = getPublisher()
  if (!pub) {
    throw new TelegramConnectionError()
  }

  // Publish sign-in-2fa request
  await pub.publish(
    telegramChannels.auth,
    JSON.stringify({
      action: 'sign-in-2fa',
      sessionId: client.sessionId,
      password,
    })
  )

  // Wait for response - telegram-service 'signed-in' action yuboradi
  const response = await waitForResponse(
    telegramChannels.authResponse,
    (data) => data.sessionId === client.sessionId && data.action === 'signed-in',
    TIMEOUT.AUTH
  )

  if (!response.success) {
    throw new TelegramAuthError(
      response.error || 'Failed to sign in with 2FA',
      { sessionId: client.sessionId }
    )
  }

  if (!response.user) {
    throw new TelegramAuthError('No user info received', {
      sessionId: client.sessionId,
    })
  }

  if (!response.sessionString) {
    throw new TelegramAuthError('No session string received', {
      sessionId: client.sessionId,
    })
  }

  // Update client with session string
  client.sessionString = response.sessionString

  return response.user
}

/**
 * Get Session String
 * 
 * Client'dagi session string'ni qaytaradi
 * 
 * @param client - Client stub
 * @returns Session string
 */
export function getSessionString(client: TelegramClientStub): string {
  return client.sessionString || ''
}
