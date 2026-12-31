/**
 * Telegram Client Creator
 * 
 * Yangi Telegram client yaratish uchun Redis bridge
 */

import { logger } from '../../logger'
import { TelegramConnectionError, TelegramAuthError } from '../errors/telegram-errors'
import type { TelegramClientStub, TelegramUserInfo } from '../types'

/**
 * Create Telegram Client Configuration
 */
export interface CreateTelegramClientConfig {
  apiId?: number
  apiHash?: string
  phone: string
}

interface TelegramServiceAuthResponse {
  success: boolean
  action: string
  sessionId?: string
  phoneCodeHash?: string
  isCodeViaApp?: boolean
  sessionString?: string
  need2FA?: boolean
  user?: TelegramUserInfo
  error?: string
  code?: string
  retryable?: boolean
  waitSeconds?: number
}

export const TELEGRAM_SERVICE_DOWN =
  "Telegram servisi javob bermadi. Iltimos, keyinroq qayta urinib ko'ring yoki administrator bilan bog'laning."

// Connecting takes up to 30 seconds in the service, and GramJS sits out flood waits of up to a minute.
// A code request makes two calls, and the settings page gives up after 120 seconds.
const AUTH_SERVICE_TIMEOUT_MS = 75_000

export function getTelegramServiceUrl() {
  return process.env.TELEGRAM_SERVICE_URL || "http://127.0.0.1:3002"
}

export async function callTelegramAuthService(
  payload: Record<string, unknown>
): Promise<TelegramServiceAuthResponse> {
  const baseUrl = getTelegramServiceUrl()
  if (!baseUrl) {
    throw new TelegramConnectionError('Telegram service URL not configured')
  }
  const serviceKey = process.env.TELEGRAM_SERVICE_API_KEY
  if (!serviceKey) {
    throw new TelegramConnectionError('Telegram service API key not configured')
  }

  let response: Response
  let data: TelegramServiceAuthResponse
  try {
    response = await fetch(`${baseUrl}/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Telegram-Service-Key': serviceKey },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(AUTH_SERVICE_TIMEOUT_MS),
    })
    data = (await response.json()) as TelegramServiceAuthResponse
  } catch (error) {
    logger.warn({ err: error, action: payload.action }, 'telegram-service gave no usable answer')
    throw new TelegramConnectionError(TELEGRAM_SERVICE_DOWN)
  }

  if (!response.ok) {
    // The service sends a readable text; the code tells the caller whether the login can go on.
    throw new TelegramAuthError(data.error || `Telegram service error (${response.status})`, {
      code: data.code,
      waitSeconds: data.waitSeconds,
    })
  }

  return data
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
  const safePhone = config.phone.replace(/[^a-zA-Z0-9_-]/g, "")
  const sessionId = `auth-${safePhone}-${Date.now()}`

  const response = await callTelegramAuthService({
    action: 'create-client',
    sessionId,
    phone: config.phone,
  })

  if (!response.success) {
    throw new TelegramAuthError(
      response.error || 'Failed to create client',
      { sessionId, phone: config.phone }
    )
  }

  return {
    sessionId,
    phone: config.phone,
    sessionString: response.sessionString ?? '',
  }
}
