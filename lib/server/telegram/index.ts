/**
 * Telegram Module - Public API
 * 
 * Barcha Telegram funksiyalari uchun yagona entry point
 */

// Types
export * from './types'

// Errors
export * from './errors/telegram-errors'

// Config
export { telegramChannels, withTelegramPrefix } from './config/channels'
export type { TelegramChannel } from './config/channels'
export { CACHE_TTL, TIMEOUT, LOCK, SLA, RETRY, REDIS } from './config/constants'

// Auth
export {
  createTelegramClient,
  sendPhoneCode,
  signInWithCode,
  signInWith2FA,
  getSessionString,
} from './auth'
export type { CreateTelegramClientConfig } from './auth/client-creator'

// Client
export { activateTelegramClient, getMe } from './client'
export { downloadProfilePhoto } from './client/profile-photo'
export type { ProfilePhotoResult } from './client/profile-photo'

// Messaging
export { sendTelegramMessage, handleIncomingTelegramMessage } from './messaging'

// Session
export {
  handleSessionTerminated,
  syncTelegramHistory,
  disconnectTelegramClient,
} from './session'

// Bridge
export { startTelegramBridge, stopTelegramBridge } from './bridge'

// Redis (for advanced usage)
export { getPublisher, getReadyPublisher, closePublisher, isPublisherConnected } from './redis/publisher'
export {
  ensureSubscriber,
  subscribeToChannels,
  waitForResponse,
  closeSubscriber,
  isSubscriberConnected,
} from './redis/subscriber'
export { createRedisConnection, getRedisUrl, isRedisConfigured } from './redis/connection'
export type { RedisConnectionOptions } from './redis/connection'
