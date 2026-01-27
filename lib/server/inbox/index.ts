export * from '../inbound'
export * from '../outbound'
export * from '../templates'

// Telegram exports
export {
  sendTelegramMessage,
  createTelegramClient,
  sendPhoneCode,
  signInWithCode,
  signInWith2FA,
  getSessionString,
  activateTelegramClient,
  getMe,
  handleIncomingTelegramMessage,
  handleSessionTerminated,
  syncTelegramHistory,
  disconnectTelegramClient,
  startTelegramBridge,
} from '../telegram-client'

// WhatsApp exports
export {
  createWhatsAppClient,
  getConnectedClient as getWhatsAppConnectedClient,
  waitForWhatsAppClientConnected,
  sendWhatsAppMessage,
  disconnectClient as disconnectWhatsAppClient,
  initializeAllWhatsAppClients,
  activeClients as whatsappActiveClients
} from '../whatsapp-client'

export * from '../whatsapp-service'
