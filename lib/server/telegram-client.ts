/**
 * Telegram Client - Backward Compatibility Layer
 * 
 * Bu fayl eski import'larni qo'llab-quvvatlash uchun
 * Barcha funksiyalar yangi modular strukturadan re-export qilinadi
 */

// Re-export everything from new modular structure
export * from './telegram'

// Legacy default export
export { startTelegramBridge as default } from './telegram'

// Explicit re-exports for better IDE support
export type {
  TelegramUserInfo,
  TelegramClientStub,
  TelegramCredentials,
  TelegramResponse,
  TelegramAuthResponse,
  TelegramMessageSentResponse,
  TelegramUserInfoResponse,
  TelegramActivateResponse,
  IncomingTelegramMessage,
  SessionTerminatedEvent,
  SendMessageRequest,
  SendMessageResult,
  CreateTelegramClientConfig,
  RedisConnectionOptions,
  TelegramChannel,
} from './telegram'

export {
  // Auth functions
  createTelegramClient,
  sendPhoneCode,
  signInWithCode,
  signInWith2FA,
  getSessionString,
  
  // Client functions
  activateTelegramClient,
  getMe,
  
  // Messaging functions
  sendTelegramMessage,
  handleIncomingTelegramMessage,
  
  // Session functions
  handleSessionTerminated,
  syncTelegramHistory,
  disconnectTelegramClient,
  
  // Bridge functions
  startTelegramBridge,
  stopTelegramBridge,
  
  // Config
  telegramChannels,
  withTelegramPrefix,
  CACHE_TTL,
  TIMEOUT,
  LOCK,
  SLA,
  RETRY,
  REDIS,
  
  // Errors
  TelegramError,
  TelegramConnectionError,
  TelegramTimeoutError,
  TelegramAuthError,
  TelegramValidationError,
  TelegramMessageError,
} from './telegram'
