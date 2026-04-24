import { logger } from './logger'

export enum TelegramErrorCode {
  AUTH_KEY_UNREGISTERED = 'AUTH_KEY_UNREGISTERED',
  SESSION_EXPIRED = 'SESSION_EXPIRED',
  PHONE_CODE_INVALID = 'PHONE_CODE_INVALID',
  PHONE_CODE_EXPIRED = 'PHONE_CODE_EXPIRED',
  PASSWORD_HASH_INVALID = 'PASSWORD_HASH_INVALID',
  FILE_REFERENCE_EXPIRED = 'FILE_REFERENCE_EXPIRED',
  FLOOD_WAIT = 'FLOOD_WAIT',
  NETWORK_ERROR = 'NETWORK_ERROR',
  CLIENT_NOT_FOUND = 'CLIENT_NOT_FOUND',
  UNKNOWN_ERROR = 'UNKNOWN_ERROR',
}

export interface SafeError {
  code: TelegramErrorCode
  message: string
  retryable: boolean
}

/**
 * Convert internal errors to safe, user-friendly errors
 */
export function toSafeError(error: unknown): SafeError {
  const errorMessage = error instanceof Error ? error.message : String(error)
  
  // Log full error internally
  logger.error('Telegram error:', error)
  
  // Auth errors
  if (errorMessage.includes('AUTH_KEY_UNREGISTERED')) {
    return {
      code: TelegramErrorCode.AUTH_KEY_UNREGISTERED,
      message: 'Telegram sessiyasi yaroqsiz. Qaytadan ulanish kerak.',
      retryable: false,
    }
  }
  
  if (errorMessage.includes('SESSION_PASSWORD_NEEDED')) {
    return {
      code: TelegramErrorCode.SESSION_EXPIRED,
      message: 'Ikki bosqichli autentifikatsiya talab qilinadi.',
      retryable: false,
    }
  }
  
  if (errorMessage.includes('PHONE_CODE_INVALID')) {
    return {
      code: TelegramErrorCode.PHONE_CODE_INVALID,
      message: 'Tasdiqlash kodi noto\'g\'ri.',
      retryable: true,
    }
  }
  
  if (errorMessage.includes('PHONE_CODE_EXPIRED')) {
    return {
      code: TelegramErrorCode.PHONE_CODE_EXPIRED,
      message: 'Tasdiqlash kodi muddati tugagan. Yangi kod so\'rang.',
      retryable: true,
    }
  }
  
  if (errorMessage.includes('PASSWORD_HASH_INVALID')) {
    return {
      code: TelegramErrorCode.PASSWORD_HASH_INVALID,
      message: 'Parol noto\'g\'ri.',
      retryable: true,
    }
  }
  
  // File errors
  if (errorMessage.includes('FILE_REFERENCE') || errorMessage.includes('FILE_REFERENCE_EXPIRED')) {
    return {
      code: TelegramErrorCode.FILE_REFERENCE_EXPIRED,
      message: 'Fayl havolasi eskirgan. Qayta yuklash mumkin emas.',
      retryable: false,
    }
  }
  
  // Rate limiting
  if (errorMessage.includes('FLOOD_WAIT')) {
    const match = errorMessage.match(/FLOOD_WAIT_(\d+)/)
    const seconds = match ? parseInt(match[1]) : 60
    return {
      code: TelegramErrorCode.FLOOD_WAIT,
      message: `Juda ko'p so'rov. ${seconds} soniyadan keyin qayta urinib ko'ring.`,
      retryable: true,
    }
  }
  
  // Network errors
  if (errorMessage.includes('ETIMEDOUT') || errorMessage.includes('ECONNREFUSED') || errorMessage.includes('ENOTFOUND')) {
    return {
      code: TelegramErrorCode.NETWORK_ERROR,
      message: 'Tarmoq xatosi. Qayta urinib ko\'ring.',
      retryable: true,
    }
  }
  
  // Client not found
  if (errorMessage.includes('Client not found')) {
    return {
      code: TelegramErrorCode.CLIENT_NOT_FOUND,
      message: 'Telegram mijoz topilmadi. Qaytadan ulanish kerak.',
      retryable: false,
    }
  }
  
  // Generic error
  return {
    code: TelegramErrorCode.UNKNOWN_ERROR,
    message: 'Telegram bilan bog\'lanishda xatolik yuz berdi.',
    retryable: true,
  }
}

/**
 * Check if error is retryable
 */
export function isRetryableError(error: unknown): boolean {
  const safeError = toSafeError(error)
  return safeError.retryable
}

/**
 * Check if error is auth-related
 */
export function isAuthError(error: unknown): boolean {
  const errorMessage = error instanceof Error ? error.message : String(error)
  return (
    errorMessage.includes('AUTH_KEY') ||
    errorMessage.includes('Session not authorized') ||
    errorMessage.includes('SESSION_REVOKED') ||
    errorMessage.includes('SESSION_PASSWORD') ||
    errorMessage.includes('PHONE_CODE') ||
    errorMessage.includes('PASSWORD_HASH')
  )
}
