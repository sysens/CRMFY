/**
 * Telegram Redis Channel Names
 * 
 * Barcha Redis pub/sub channel nomlari
 * bir joyda to'plangan.
 */

const TELEGRAM_REDIS_PREFIX = process.env.TELEGRAM_REDIS_PREFIX ?? ""

/**
 * Add Telegram prefix to channel name
 */
export const withTelegramPrefix = (key: string): string => 
  `${TELEGRAM_REDIS_PREFIX}${key}`

/**
 * Telegram Redis Channels
 */
export const telegramChannels = {
  /** Send message request channel */
  send: withTelegramPrefix("telegram:send"),
  
  /** Auth request channel */
  auth: withTelegramPrefix("telegram:auth"),
  
  /** Sync history request channel */
  syncHistory: withTelegramPrefix("telegram:sync-history"),
  
  /** Get user info request channel */
  getMe: withTelegramPrefix("telegram:get-me"),
  
  /** Activate client request channel */
  activateClient: withTelegramPrefix("telegram:activate-client"),
  
  /** Auth response channel */
  authResponse: withTelegramPrefix("telegram:auth-response"),
  
  /** Message sent confirmation channel */
  sent: withTelegramPrefix("telegram:sent"),
  
  /** User info response channel */
  userInfo: withTelegramPrefix("telegram:user-info"),
  
  /** Incoming message channel */
  message: withTelegramPrefix("telegram:message"),
  
  /** Activate client response channel */
  activateResponse: withTelegramPrefix("telegram:activate-response"),
  
  /** Session terminated notification channel */
  sessionTerminated: withTelegramPrefix("telegram:session-terminated"),
  
  /** Disconnect request channel */
  disconnect: withTelegramPrefix("telegram:disconnect"),
} as const

/**
 * Channel type for type safety
 */
export type TelegramChannel = typeof telegramChannels[keyof typeof telegramChannels]
