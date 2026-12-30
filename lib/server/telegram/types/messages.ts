/**
 * Telegram Message Types
 */

import type { LastSeenPeriod } from '@/lib/types/inbox'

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
  /** User'ning ismi (agar mavjud bo'lsa) */
  firstName?: string
  /** User'ning familiyasi (agar mavjud bo'lsa) */
  lastName?: string
  /** User'ning username'i (agar mavjud bo'lsa) */
  username?: string
  /** User'ning telefoni (agar mavjud bo'lsa) */
  phone?: string
  /** User'ning avatar URL'i (agar mavjud bo'lsa) */
  avatarUrl?: string
  media?: boolean
  mediaInfo?: {
    fileId: string
    mimeType?: string
    fileName?: string
    isVideoNote?: boolean
    /** Provider file size in bytes (telegram-service), if known */
    fileSize?: number
  }
  /** Media album (guruhli rasm/video) uchun identifikator */
  groupedId?: string
  timestamp: number
  /** CRM subscriber Redis xabarni qabul qilgan vaqt (Date.now ms) */
  realtimeSourceTs?: number
  isHistory?: boolean
  /** Xabar hozirgi akkaunt tomonidan yuborilganmi (GramJS message.out) */
  isOutgoing?: boolean
  /** Qo'ng'iroq xabari: outgoing, incoming, missed, declined, canceled */
  callType?: string
  /** Qo'ng'iroq davomiyligi (sekund) */
  callDurationSeconds?: number
}

/**
 * User Status Update (online/offline)
 */
export interface UserStatusUpdate {
  type: 'user_status'
  channelAccountId: string
  workspaceId: string
  userId: string
  isOnline: boolean
  /** Unix seconds; for an online user, when the status expires */
  lastSeen?: number
  lastSeenPeriod?: LastSeenPeriod
  timestamp: number
}

/**
 * Read Receipt – mijoz bizning chiquvchi xabarlarimizni o'qiganida
 */
export interface ReadReceiptUpdate {
  type: 'read_receipt'
  channelAccountId: string
  workspaceId: string
  /** Telegram chat ID (user chatda = userId) */
  chatId: string
  /** Shu ID gacha bo'lgan chiquvchi xabarlar o'qilgan */
  maxId: number
  timestamp: number
}

/**
 * Inbox Read – foydalanuvchi Telegram ilovasida bizning kiruvchi xabarlarni o'qiganda
 * (conversation.unreadCount ni CRM tarafda qolgan o'qilmaganlar soniga tenglash uchun).
 */
export interface InboxReadUpdate {
  type: 'inbox_read'
  channelAccountId: string
  workspaceId: string
  /** Telegram chat ID (user chatda = userId) */
  chatId: string
  /** Telegram tomonidan berilgan oxirgi o'qilgan xabar ID (informativ) */
  maxId: number
  /** Chatda hali o'qilmay qolgan xabarlar soni */
  stillUnreadCount?: number
  timestamp: number
}

/**
 * Inbox unread snapshot – Telegram dialog ro'yxatidagi unreadCount bilan
 * CRM conversation.unreadCount ni aniq moslashtirish uchun.
 */
export interface InboxUnreadSnapshotUpdate {
  type: 'inbox_unread_snapshot'
  channelAccountId: string
  workspaceId: string
  /** Telegram chat ID (user chatda = userId) */
  chatId: string
  /** Telegram dialogidagi hozirgi unread count */
  unreadCount: number
  timestamp: number
}

/** Telegram ilovasida tahrirlangan xabar */
export interface MessageEditedUpdate {
  type: 'message_edited'
  channelAccountId: string
  workspaceId: string
  /** Telegram chat ID (user chatda = userId) */
  chatId: string
  messageId: number
  text: string
  /** Xabar yuborilgan (tahrirlangan emas) vaqt, ms */
  sentAt: number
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
