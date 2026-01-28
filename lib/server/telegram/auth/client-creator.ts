/**
 * Telegram Client Creator
 * 
 * Yangi Telegram client yaratish uchun Redis bridge
 */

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
  sessionString?: string
  need2FA?: boolean
  user?: TelegramUserInfo
  error?: string
  code?: string
  retryable?: boolean
}

function getTelegramServiceUrl() {
  const isDev = process.env.NODE_ENV !== "production"
  return process.env.TELEGRAM_SERVICE_URL || (isDev ? "http://localhost:3002" : "")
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
  try {
    response = await fetch(`${baseUrl}/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Telegram-Service-Key': serviceKey },
      body: JSON.stringify(payload),
    })
  } catch (error) {
    throw new TelegramConnectionError(
      error instanceof Error ? error.message : 'Failed to reach Telegram service'
    )
  }

  let data: TelegramServiceAuthResponse
  try {
    data = (await response.json()) as TelegramServiceAuthResponse
  } catch (error) {
    throw new TelegramConnectionError('Invalid response from Telegram service')
  }

  if (!response.ok) {
    throw new TelegramConnectionError(data.error || `Telegram service error (${response.status})`)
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
