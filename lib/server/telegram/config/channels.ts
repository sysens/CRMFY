/**
 * Telegram Redis Channel Names
 * 
 * Barcha Redis pub/sub channel nomlari
 * bir joyda to'plangan.
 */

const TELEGRAM_REDIS_PREFIX = process.env.TELEGRAM_REDIS_PREFIX ?? ""

export const withTelegramPrefix = (key: string): string => 
  `${TELEGRAM_REDIS_PREFIX}${key}`

export const telegramChannels = {
  send: withTelegramPrefix("telegram:send"),
  auth: withTelegramPrefix("telegram:auth"),
  syncHistory: withTelegramPrefix("telegram:sync-history"),
  getMe: withTelegramPrefix("telegram:get-me"),
  disconnect: withTelegramPrefix("telegram:disconnect"),
  downloadMedia: withTelegramPrefix("telegram:download-media"),
  downloadProfilePhoto: withTelegramPrefix("telegram:download-profile-photo"),
  activateClient: withTelegramPrefix("telegram:activate-client"),
  markRead: withTelegramPrefix("telegram:mark-read"),
  editMessage: withTelegramPrefix("telegram:edit-message"),
  authResponse: withTelegramPrefix("telegram:auth-response"),
  sent: withTelegramPrefix("telegram:sent"),
  messageEdited: withTelegramPrefix("telegram:message-edited"),
  userInfo: withTelegramPrefix("telegram:user-info"),
  message: withTelegramPrefix("telegram:message"),
  syncComplete: withTelegramPrefix("telegram:sync-complete"),
  disconnectResponse: withTelegramPrefix("telegram:disconnect-response"),
  activateResponse: withTelegramPrefix("telegram:activate-response"),
  sessionTerminated: withTelegramPrefix("telegram:session-terminated"),
  profilePhotoResponse: (requestId: string) => withTelegramPrefix(`telegram:profile-photo-response:${requestId}`),
  getPeerInfo: withTelegramPrefix("telegram:get-peer-info"),
  peerInfo: withTelegramPrefix("telegram:peer-info"),
} as const

export type TelegramChannel = typeof telegramChannels[keyof typeof telegramChannels]
