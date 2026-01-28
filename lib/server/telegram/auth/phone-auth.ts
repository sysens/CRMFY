/**
 * Telegram Phone Authentication
 * 
 * Phone number bilan authentication uchun funksiyalar
 */

import { TelegramAuthError } from '../errors/telegram-errors'
import type { TelegramClientStub, TelegramUserInfo } from '../types'
import { callTelegramAuthService } from './client-creator'

/**
 * Send Phone Verification Code
 * 
 * Telefon raqamiga SMS kod yuboradi
 * 
 * @param client - Client stub
 * @param phone - Phone number
 * @returns Phone code hash
 * @throws {TelegramConnectionError} Redis configured bo'lmasa
 * @throws {TelegramAuthError} Kod yuborish muvaffaqiyatsiz bo'lsa
 */
export async function sendPhoneCode(
  client: TelegramClientStub,
  phone: string
): Promise<{ phoneCodeHash: string }> {
  const response = await callTelegramAuthService({
    action: 'send-code',
    sessionId: client.sessionId,
    phone,
  })

  if (!response.success) {
    throw new TelegramAuthError(
      response.error || 'Failed to send code',
      { sessionId: client.sessionId, phone }
    )
  }

  if (!response.phoneCodeHash) {
    throw new TelegramAuthError('No phoneCodeHash received', {
      sessionId: client.sessionId,
    })
  }

  return { phoneCodeHash: response.phoneCodeHash }
}

/**
 * Sign In with Verification Code
 * 
 * SMS kod bilan login qiladi
 * 
 * @param client - Client stub
 * @param phone - Phone number
 * @param phoneCodeHash - Phone code hash from sendPhoneCode
 * @param code - Verification code from SMS
 * @returns User info
 * @throws {TelegramConnectionError} Redis configured bo'lmasa
 * @throws {TelegramAuthError} Login muvaffaqiyatsiz bo'lsa
 */
export async function signInWithCode(
  client: TelegramClientStub,
  phone: string,
  phoneCodeHash: string,
  code: string
): Promise<TelegramUserInfo> {
  const response = await callTelegramAuthService({
    action: 'sign-in',
    sessionId: client.sessionId,
    phone,
    phoneCodeHash,
    code,
  })

  if (!response.success) {
    throw new TelegramAuthError(
      response.error || 'Failed to sign in',
      { sessionId: client.sessionId, phone, details: response }
    )
  }

  // Handle 2FA requirement
  if (response.need2FA) {
    client.sessionString = response.sessionString
    const error = new TelegramAuthError('SESSION_PASSWORD_NEEDED', {
      sessionId: client.sessionId,
      need2FA: true,
      sessionString: response.sessionString,
    })
    throw error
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
