export interface TelegramError extends Error {
  code?: number
  message: string
}

export interface AuthRequestData {
  action: 'create-client' | 'send-code' | 'sign-in' | 'sign-in-2fa' | 'cancel'
  sessionId: string
  phone?: string
  code?: string
  password?: string
  phoneCodeHash?: string
  sessionString?: string
}

export interface SendMessageData {
  channelAccountId: string
  chatId: string
  text: string
  messageId: string
  media?: { url: string }
}

export interface EditMessageData {
  channelAccountId: string
  chatId: string
  externalMessageId: number
  text: string
  requestId: string
}

export interface SyncHistoryData {
  channelAccountId: string
  workspaceId: string
  chatId?: string
  limit?: number
}

export interface GetMeData {
  channelAccountId: string
  requestId: string
}

export interface DisconnectData {
  channelAccountId: string
  requestId?: string
  logOut?: boolean
}

export interface DownloadMediaData {
  channelAccountId: string
  fileId: string
  requestId: string
  workspaceId: string
  /** Optional provider file size (bytes) – lets oversized files be rejected before downloading. */
  fileSize?: number | string
  /** Original file name chosen by the sender (untrusted). */
  fileName?: string
  /** Provider MIME type (untrusted) or `video_note`. */
  mediaType?: string
}

export interface MediaInfo {
  fileId: string
  mimeType?: string
  fileName?: string
  /** Telegram video note (dumaloq video) */
  isVideoNote?: boolean
  /** Provider file size in bytes (document.size / largest photo size), if known. */
  fileSize?: number
}

export interface DownloadProfilePhotoData {
  channelAccountId: string
  userId: string // Telegram user ID
  requestId: string
  workspaceId: string
}

export interface MarkChatReadData {
  channelAccountId: string
  chatId: string
  workspaceId: string
}

export interface GetPeerInfoData {
  channelAccountId: string
  /** Set when the CRM also wants the current online status of the user. */
  workspaceId?: string
  userId: string
  requestId: string
}
