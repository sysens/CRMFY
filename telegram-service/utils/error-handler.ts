import { logger } from './logger'

export enum TelegramErrorCode {
  AUTH_KEY_UNREGISTERED = 'AUTH_KEY_UNREGISTERED',
  SESSION_EXPIRED = 'SESSION_EXPIRED',
  PHONE_NUMBER_INVALID = 'PHONE_NUMBER_INVALID',
  PHONE_NUMBER_BANNED = 'PHONE_NUMBER_BANNED',
  PHONE_CODE_INVALID = 'PHONE_CODE_INVALID',
  PHONE_CODE_EXPIRED = 'PHONE_CODE_EXPIRED',
  PASSWORD_HASH_INVALID = 'PASSWORD_HASH_INVALID',
  FILE_REFERENCE_EXPIRED = 'FILE_REFERENCE_EXPIRED',
  FILE_TOO_LARGE = 'FILE_TOO_LARGE',
  FLOOD_WAIT = 'FLOOD_WAIT',
  NETWORK_ERROR = 'NETWORK_ERROR',
  CLIENT_NOT_FOUND = 'CLIENT_NOT_FOUND',
  USER_IS_BLOCKED = 'USER_IS_BLOCKED',
  YOU_BLOCKED_USER = 'YOU_BLOCKED_USER',
  INPUT_USER_DEACTIVATED = 'INPUT_USER_DEACTIVATED',
  PEER_FLOOD = 'PEER_FLOOD',
  USER_PRIVACY_RESTRICTED = 'USER_PRIVACY_RESTRICTED',
  PRIVACY_PREMIUM_REQUIRED = 'PRIVACY_PREMIUM_REQUIRED',
  CHAT_WRITE_FORBIDDEN = 'CHAT_WRITE_FORBIDDEN',
  MESSAGE_EDIT_TIME_EXPIRED = 'MESSAGE_EDIT_TIME_EXPIRED',
  MESSAGE_ID_INVALID = 'MESSAGE_ID_INVALID',
  /** Ours, not Telegram's: see handlers/edit.ts */
  MESSAGE_HAS_FORMATTING = 'MESSAGE_HAS_FORMATTING',
  UNKNOWN_ERROR = 'UNKNOWN_ERROR',
}

/** Telegram's refusals of a message that no repeat can change. */
const SEND_REFUSALS: ReadonlyArray<[TelegramErrorCode, string]> = [
  [TelegramErrorCode.USER_IS_BLOCKED, 'Mijoz bu Telegram akkauntni bloklagan. Boshqa kanal orqali bog\'laning.'],
  [TelegramErrorCode.YOU_BLOCKED_USER, 'Bu mijoz Telegramda siz tomondan bloklangan. Avval uni blokdan chiqaring.'],
  [TelegramErrorCode.INPUT_USER_DEACTIVATED, 'Mijozning Telegram akkaunti o\'chirilgan. Boshqa kanal orqali bog\'laning.'],
  [TelegramErrorCode.PEER_FLOOD, 'Telegram bu akkauntga yangi odamlarga yozishni cheklagan. Holatni @SpamBot orqali tekshiring.'],
  [TelegramErrorCode.USER_PRIVACY_RESTRICTED, 'Mijozning maxfiylik sozlamalari xabarni qabul qilmaydi. Boshqa kanal orqali bog\'laning.'],
  [TelegramErrorCode.PRIVACY_PREMIUM_REQUIRED, 'Mijoz faqat Telegram Premium egalaridan xabar oladi. Boshqa kanal orqali bog\'laning.'],
  [TelegramErrorCode.CHAT_WRITE_FORBIDDEN, 'Telegram bu chatga yozishga ruxsat bermadi. Boshqa kanal orqali bog\'laning.'],
  [TelegramErrorCode.MESSAGE_EDIT_TIME_EXPIRED, 'Xabar yuborilganiga 48 soatdan oshgan, Telegram uni tahrirlashga ruxsat bermaydi.'],
  [TelegramErrorCode.MESSAGE_ID_INVALID, 'Bu xabarni tahrirlab bo\'lmaydi: u Telegramda o\'chirilgan bo\'lishi mumkin.'],
  [TelegramErrorCode.MESSAGE_HAS_FORMATTING, 'Bu xabarda qalin matn yoki havola kabi bezak bor. Uni Telegram ilovasida tahrirlang, o\'zgarish shu yerda ham ko\'rinadi.'],
]

export interface SafeError {
  code: TelegramErrorCode
  message: string
  retryable: boolean
  /** Known only for rate limits: the next attempt before that fails too. */
  waitSeconds?: number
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
  if (isDeadSessionError(errorMessage)) {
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

  if (errorMessage.includes('PHONE_NUMBER_INVALID')) {
    safeError = {
      code: TelegramErrorCode.PHONE_NUMBER_INVALID,
      message: 'Telefon raqami noto\'g\'ri. Uni davlat kodi bilan kiriting.',
      retryable: false,
    }
    logSafeError(error, safeError, shouldLog)
    return safeError
  }

  if (errorMessage.includes('PHONE_NUMBER_BANNED')) {
    safeError = {
      code: TelegramErrorCode.PHONE_NUMBER_BANNED,
      message: 'Telegram bu raqamni bloklagan. Boshqa raqamni ulang.',
      retryable: false,
    }
    logSafeError(error, safeError, shouldLog)
    return safeError
  }

  const refusal = SEND_REFUSALS.find(([code]) => errorMessage.includes(code))
  if (refusal) {
    safeError = { code: refusal[0], message: refusal[1], retryable: false }
    logSafeError(error, safeError, shouldLog)
    return safeError
  }

  // Rate limiting. GramJS words a flood wait as "A wait of N seconds is required" and keeps N in `seconds`.
  const waitSeconds =
    error instanceof Error && 'seconds' in error && typeof error.seconds === 'number' ? error.seconds : undefined

  if (errorMessage.includes('TOO_MANY_REQUESTS') || errorMessage.includes('PHONE_NUMBER_FLOOD')) {
    safeError = {
      code: TelegramErrorCode.FLOOD_WAIT,
      message: 'Bu raqamga kod yaqinda so\'ralgan. Birozdan keyin qayta urinib ko\'ring.',
      retryable: true,
      waitSeconds,
    }
    logSafeError(error, safeError, shouldLog)
    return safeError
  }

  if (waitSeconds !== undefined) {
    safeError = {
      code: TelegramErrorCode.FLOOD_WAIT,
      message: `Juda ko'p so'rov. ${waitSeconds} soniyadan keyin qayta urinib ko'ring.`,
      retryable: true,
      waitSeconds,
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

function isDeadSessionError(errorMessage: string): boolean {
  // \b: INPUT_USER_DEACTIVATED is about the recipient, not about this account.
  return /AUTH_KEY|Session not authorized|SESSION_REVOKED|SESSION_EXPIRED|\bUSER_DEACTIVATED/.test(errorMessage)
}

/**
 * Check if error is auth-related
 */
export function isAuthError(error: unknown): boolean {
  const errorMessage = error instanceof Error ? error.message : String(error)
  return (
    isDeadSessionError(errorMessage) ||
    errorMessage.includes('SESSION_PASSWORD') ||
    errorMessage.includes('PHONE_CODE') ||
    errorMessage.includes('PASSWORD_HASH')
  )
}
