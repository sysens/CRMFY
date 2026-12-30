/**
 * Telegram Configuration Constants
 * 
 * Barcha magic numbers va configuration qiymatlari
 * bir joyda to'plangan va dokumentatsiyalangan.
 */

/** Telegram's own service account: it delivers login codes, which must never reach the shared inbox. */
export const TELEGRAM_SERVICE_USER_ID = '777000'

/**
 * Cache TTL (Time To Live) - seconds
 */
export const CACHE_TTL = {
  /** User info cache - 5 minutes */
  USER_INFO: 300,
  
  /** Session validity check - 5 minutes */
  SESSION_CHECK: 300,
} as const

/**
 * Operation Timeouts - milliseconds
 */
export const TIMEOUT = {
  /** Default operation timeout - 30 seconds */
  DEFAULT: 30000,
  
  /** Auth operations timeout - 2 minutes */
  AUTH: 120000,
  
  /** Message sending timeout - 30 seconds */
  MESSAGE_SEND: 30000,
  
  /** User info fetch timeout - 10 seconds */
  USER_INFO: 20000,

  /** Peer info resolution timeout - 5 seconds (background, bloklamaslik kerak) */
  PEER_INFO: 5000,
} as const

/**
 * Lock Configuration
 */
export const LOCK = {
  /** Message processing lock TTL - 30 seconds */
  MESSAGE_PROCESSING_TTL: 30,
  
  /** Auth request lock TTL - 2 minutes (milliseconds) */
  AUTH_REQUEST_TTL: 120000,
} as const

/**
 * SLA Configuration
 */
export const SLA = {
  /** SLA breach threshold - 1 hour (milliseconds) */
  BREACH_THRESHOLD: 3600000,
} as const

/**
 * Retry Configuration
 */
export const RETRY = {
  /** Maximum retry attempts */
  MAX_ATTEMPTS: 3,
  
  /** Backoff base delay - milliseconds */
  BACKOFF_BASE: 100,
  
  /** Maximum backoff delay - milliseconds */
  BACKOFF_MAX: 3000,
} as const

/**
 * Redis Configuration
 */
export const REDIS = {
  /** Maximum retries per request */
  MAX_RETRIES: null as number | null,
  
  /** Connection retry times before giving up */
  CONNECTION_RETRY_LIMIT: 3,
} as const
