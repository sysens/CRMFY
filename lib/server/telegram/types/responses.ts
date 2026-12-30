/**
 * Telegram Response Types
 * 
 * Mikroservisdagi javoblar uchun type definitions
 */

import type { TelegramUserInfo } from './user'

/**
 * Generic Telegram Response
 */
export interface TelegramResponse {
  sessionId?: string
  action?: string
  success?: boolean
  error?: string
  code?: string
  retryable?: boolean
  waitSeconds?: number
  sessionString?: string
  phoneCodeHash?: string
  isCodeViaApp?: boolean
  requestId?: string
  messageId?: string
  externalMessageId?: number | string
  user?: TelegramUserInfo
  need2FA?: boolean
}

/**
 * Response filter function type
 */
export interface TelegramResponseFilter {
  (data: TelegramResponse): boolean
}

/**
 * Auth Response
 */
export interface TelegramAuthResponse extends TelegramResponse {
  sessionId: string
  action: 'client-created' | 'code-sent' | 'signed-in' | 'signed-in-2fa'
  success: boolean
  phoneCodeHash?: string
  isCodeViaApp?: boolean
  sessionString?: string
  user?: TelegramUserInfo
  need2FA?: boolean
}

/**
 * Message Sent Response
 */
export interface TelegramMessageSentResponse extends TelegramResponse {
  messageId: string
  success: boolean
  externalMessageId?: number | string
}

/**
 * User Info Response
 */
export interface TelegramUserInfoResponse extends TelegramResponse {
  requestId: string
  success: boolean
  user?: TelegramUserInfo
}

/**
 * Activate Client Response
 */
export interface TelegramActivateResponse extends TelegramResponse {
  requestId: string
  success: boolean
  user?: TelegramUserInfo
}
