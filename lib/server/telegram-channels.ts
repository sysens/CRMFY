/**
 * Telegram Redis Channel Configuration
 * Centralized channel names for pub/sub communication
 */

const TELEGRAM_REDIS_PREFIX = process.env.TELEGRAM_REDIS_PREFIX ?? ""

export const withTelegramPrefix = (key: string) => `${TELEGRAM_REDIS_PREFIX}${key}`

export const telegramChannels = {
  send: withTelegramPrefix("telegram:send"),
  auth: withTelegramPrefix("telegram:auth"),
  syncHistory: withTelegramPrefix("telegram:sync-history"),
  getMe: withTelegramPrefix("telegram:get-me"),
  activateClient: withTelegramPrefix("telegram:activate-client"),
  authResponse: withTelegramPrefix("telegram:auth-response"),
  sent: withTelegramPrefix("telegram:sent"),
  userInfo: withTelegramPrefix("telegram:user-info"),
  message: withTelegramPrefix("telegram:message"),
  activateResponse: withTelegramPrefix("telegram:activate-response"),
  sessionTerminated: withTelegramPrefix("telegram:session-terminated"),
  disconnect: withTelegramPrefix("telegram:disconnect"),
  validateChat: withTelegramPrefix("telegram:validate-chat"),
  validateResponse: (requestId: string) => withTelegramPrefix(`telegram:validate-response:${requestId}`),
} as const

export type TelegramChannel = typeof telegramChannels[keyof typeof telegramChannels]
