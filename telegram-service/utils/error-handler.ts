import { logger } from './logger'

export enum TelegramErrorCode {
  AUTH_KEY_UNREGISTERED = 'AUTH_KEY_UNREGISTERED',
  SESSION_EXPIRED = 'SESSION_EXPIRED',
  PHONE_CODE_INVALID = 'PHONE_CODE_INVALID',
  PHONE_CODE_EXPIRED = 'PHONE_CODE_EXPIRED',
  PASSWORD_HASH_INVALID = 'PASSWORD_HASH_INVALID',
  FILE_REFERENCE_EXPIRED = 'FILE_REFERENCE_EXPIRED',
  FILE_TOO_LARGE = 'FILE_TOO_LARGE',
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

interface ToSafeErrorOptions {
  log?: boolean
}

/**
 * Convert internal errors to safe, user-friendly errors
 */
export function toSafeError(error: unknown, options: ToSafeErrorOptions = {}): SafeError {
  const errorMessage = error instanceof Error ? error.message : String(error)
  const shouldLog = options.log ?? true
  let safeError: SafeError
  
  // Auth errors
  if (errorMessage.includes('AUTH_KEY_UNREGISTERED')) {
    safeError = {
      code: TelegramErrorCode.AUTH_KEY_UNREGISTERED,
      message: 'Telegram sessiyasi yaroqsiz. Qaytadan ulanish kerak.',
      retryable: false,
    }
    logSafeError(error, safeError, shouldLog)
    return safeError
  }
  
  if (errorMessage.includes('SESSION_PASSWORD_NEEDED')) {
    safeError = {
      code: TelegramErrorCode.SESSION_EXPIRED,
      message: 'Ikki bosqichli autentifikatsiya talab qilinadi.',
      retryable: false,
    }
    logSafeError(error, safeError, shouldLog)
    return safeError
  }
  
  if (errorMessage.includes('PHONE_CODE_INVALID')) {
    safeError = {
      code: TelegramErrorCode.PHONE_CODE_INVALID,
      message: 'Tasdiqlash kodi noto\'g\'ri.',
      retryable: true,
    }
    logSafeError(error, safeError, shouldLog)
    return safeError
  }
  
  if (errorMessage.includes('PHONE_CODE_EXPIRED')) {
    safeError = {
      code: TelegramErrorCode.PHONE_CODE_EXPIRED,
      message: 'Tasdiqlash kodi muddati tugagan. Yangi kod so\'rang.',
      retryable: true,
    }
    logSafeError(error, safeError, shouldLog)
    return safeError
  }
  
  if (errorMessage.includes('PASSWORD_HASH_INVALID')) {
    safeError = {
      code: TelegramErrorCode.PASSWORD_HASH_INVALID,
      message: 'Parol noto\'g\'ri.',
      retryable: true,
    }
    logSafeError(error, safeError, shouldLog)
    return safeError
  }
  
  // File errors
  if (errorMessage.includes('FILE_REFERENCE') || errorMessage.includes('FILE_REFERENCE_EXPIRED')) {
    safeError = {
      code: TelegramErrorCode.FILE_REFERENCE_EXPIRED,
      message: 'Fayl havolasi eskirgan. Qayta yuklash mumkin emas.',
      retryable: false,
    }
    logSafeError(error, safeError, shouldLog)
    return safeError
  }

  if (errorMessage.includes('FILE_TOO_LARGE')) {
    safeError = {
      code: TelegramErrorCode.FILE_TOO_LARGE,
      message: 'Fayl hajmi juda katta. Yuklab bo\'lmaydi.',
      retryable: false,
    }
    if (shouldLog) {
      logger.warn('Telegram media rejected: file too large', { code: safeError.code })
    }
    return safeError
  }

  // Rate limiting
  if (errorMessage.includes('FLOOD_WAIT')) {
    const match = errorMessage.match(/FLOOD_WAIT_(\d+)/)
    const seconds = match ? parseInt(match[1]) : 60
    safeError = {
      code: TelegramErrorCode.FLOOD_WAIT,
      message: `Juda ko'p so'rov. ${seconds} soniyadan keyin qayta urinib ko'ring.`,
      retryable: true,
    }
    logSafeError(error, safeError, shouldLog)
    return safeError
  }
  
  // Network errors
  if (errorMessage.includes('ETIMEDOUT') || errorMessage.includes('ECONNREFUSED') || errorMessage.includes('ENOTFOUND')) {
    safeError = {
      code: TelegramErrorCode.NETWORK_ERROR,
      message: 'Tarmoq xatosi. Qayta urinib ko\'ring.',
      retryable: true,
    }
    logSafeError(error, safeError, shouldLog)
    return safeError
  }
  
  // Client not found
  if (errorMessage.includes('Client not found')) {
    safeError = {
      code: TelegramErrorCode.CLIENT_NOT_FOUND,
      message: 'Telegram mijoz topilmadi. Qaytadan ulanish kerak.',
      retryable: false,
    }
    logSafeError(error, safeError, shouldLog)
    return safeError
  }
  
  // Generic error
  safeError = {
    code: TelegramErrorCode.UNKNOWN_ERROR,
    message: 'Telegram bilan bog\'lanishda xatolik yuz berdi.',
    retryable: true,
  }
  logSafeError(error, safeError, shouldLog)
  return safeError
}

function logSafeError(error: unknown, safeError: SafeError, shouldLog: boolean): void {
  if (!shouldLog) return

  if (safeError.code === TelegramErrorCode.FILE_REFERENCE_EXPIRED) {
    logger.warn('Telegram media file reference expired', {
      code: safeError.code,
      retryable: safeError.retryable,
    })
    return
  }

  logger.error('Telegram error:', error)
}

/**
 * Check if error is retryable
 */
export function isRetryableError(error: unknown): boolean {
  const safeError = toSafeError(error, { log: false })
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
