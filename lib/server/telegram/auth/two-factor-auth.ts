/**
 * Telegram Two-Factor Authentication
 * 
 * 2FA (Two-Factor Authentication) uchun funksiyalar
 */

import { TelegramAuthError } from '../errors/telegram-errors'
import type { TelegramClientStub, TelegramUserInfo } from '../types'
import { callTelegramAuthService } from './client-creator'
import { decryptTelegramSession, encryptTelegramSession } from "@/lib/server/telegram/crypto"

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
  const response = await callTelegramAuthService({
    action: 'sign-in-2fa',
    sessionId: client.sessionId,
    password,
    // The service decrypts it to resume the login when its own half-open client is gone.
    sessionString: client.sessionString ? encryptTelegramSession(client.sessionString) : undefined,
  })

  if (!response.success) {
    throw new TelegramAuthError(
      response.error || 'Failed to sign in with 2FA',
      { sessionId: client.sessionId, details: response }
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
  client.sessionString = decryptTelegramSession(response.sessionString)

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
