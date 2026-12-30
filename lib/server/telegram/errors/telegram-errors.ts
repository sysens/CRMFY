/**
 * Telegram Error Classes
 * 
 * Consistent error handling uchun custom error classes
 */

/**
 * Base Telegram Error
 */
export class TelegramError extends Error {
  constructor(
    message: string,
    public code?: string,
    public details?: unknown
  ) {
    super(message)
    this.name = 'TelegramError'
    
    // Maintain proper stack trace
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, this.constructor)
    }
  }
}

/**
 * Telegram Connection Error
 * 
 * Redis yoki network connection muammolari
 */
export class TelegramConnectionError extends TelegramError {
  constructor(message: string = 'Redis not configured') {
    super(message, 'TELEGRAM_CONNECTION_ERROR')
    this.name = 'TelegramConnectionError'
  }
}

/**
 * Telegram Timeout Error
 * 
 * Operation timeout muammolari
 */
export class TelegramTimeoutError extends TelegramError {
  constructor(operation: string, timeoutMs: number) {
    super(
      `Telegram ${operation} timed out after ${timeoutMs}ms`,
      'TELEGRAM_TIMEOUT'
    )
    this.name = 'TelegramTimeoutError'
  }
}

/**
 * Telegram Auth Error
 * 
 * Authentication muammolari
 */
export class TelegramAuthError extends TelegramError {
  constructor(message: string, details?: unknown) {
    super(message, 'TELEGRAM_AUTH_ERROR', details)
    this.name = 'TelegramAuthError'
  }
}

/**
 * Telegram Validation Error
 * 
 * Input validation muammolari
 */
export class TelegramValidationError extends TelegramError {
  constructor(field: string, message: string) {
    super(
      `Validation failed for ${field}: ${message}`,
      'TELEGRAM_VALIDATION_ERROR',
      { field }
    )
    this.name = 'TelegramValidationError'
  }
}

/**
 * Telegram Message Error
 * 
 * Message sending/receiving muammolari
 */
export class TelegramMessageError extends TelegramError {
  /** false: a repeat of the same message cannot succeed. */
  retryable?: boolean
  /** Seconds until the next attempt can succeed. */
  waitSeconds?: number

  constructor(message: string, details?: unknown, retry: { retryable?: boolean; waitSeconds?: number } = {}) {
    super(message, 'TELEGRAM_MESSAGE_ERROR', details)
    this.name = 'TelegramMessageError'
    this.retryable = retry.retryable
    this.waitSeconds = retry.waitSeconds
  }
}

/**
 * Check if error is a Telegram error
 */
export function isTelegramError(error: unknown): error is TelegramError {
  return error instanceof TelegramError
}

/**
 * Get error message safely
 */
export function getTelegramErrorMessage(error: unknown): string {
  if (isTelegramError(error)) {
    return error.message
  }
  
  if (error instanceof Error) {
    return error.message
  }
  
  return String(error)
}
