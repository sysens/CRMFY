/**
 * Telegram Message Types
 */

/**
 * Incoming Telegram Message
 */
export interface IncomingTelegramMessage {
  channelAccountId: string
  workspaceId: string
  chatId: string
  messageId: number
  text: string
  fromId?: string
  media?: boolean
  mediaInfo?: {
    fileId: string
    mimeType?: string
    fileName?: string
  }
  timestamp: number
  isHistory?: boolean
}

/**
 * Session Terminated Event
 */
export interface SessionTerminatedEvent {
  channelAccountId: string
  workspaceId: string
  reason: string
}

/**
 * Send Message Request
 */
export interface SendMessageRequest {
  channelAccountId: string
  chatId: string
  text: string
  messageId: string
}

/**
 * Send Message Result
 */
export interface SendMessageResult {
  id: string
  externalMessageId?: string
}
