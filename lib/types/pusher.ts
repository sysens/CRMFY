/**
 * Pusher Event Types
 * 
 * Real-time event type definitions for Pusher channels
 */

import type { LastSeenPeriod } from './inbox'

// Message Events
export interface MessageReceivedEvent {
  conversationId: string
  messageId: string
  /** Suhbat bloklangan: xabar saqlanadi, lekin operator bezovta qilinmaydi */
  muted?: boolean
  text?: string
  direction?: 'in' | 'out'
  message?: {
    id?: string
    text?: string
    mediaType?: string | null
    mediaUrl?: string | null
    mediaGroupId?: string | null
    hasMedia?: boolean
    direction?: 'in' | 'out'
    createdAt?: string
    callType?: 'outgoing' | 'incoming' | 'missed' | 'declined' | 'canceled' | null
    callDurationSeconds?: number | null
  }
  createdAt?: string
}

export interface MessageSentEvent {
  messageId: string
  status: 'sent' | 'read' | 'failed'
  conversationId?: string
}

// Deal Events
export interface DealUpdatedEvent {
  dealId: string
  stageId?: string
  ownerId?: string
  status?: string
  title?: string
}

export interface DealStageChangedEvent {
  dealId: string
  fromStageId: string
  toStageId: string
  pipelineId: string
}

export interface LeadUpdatedEvent {
  leadId: string
  status?: string
  ownerId?: string | null
  previousStatus?: string | null
  previousOwnerId?: string | null
}

// Notification Event
export interface NotificationEvent {
  id: string
  title: string
  body: string
  type: string
  link?: string
  totalUnread?: number
}

// Conversation Event
export interface ConversationUpdatedEvent {
  conversationId: string
  unreadCount?: number
  archivedAt?: string | null
  blockedAt?: string | null
  deletedAt?: string | null
  /** Bog'langan mijoz yoki bitim o'zgarganda yuboriladi */
  contactId?: string | null
  dealId?: string | null
  /** Mijoz o'z ilovasida tahrirlagan yoki o'chirgan xabarlar */
  editedMessages?: { id: string; text: string }[]
  deletedMessageIds?: string[]
  /** Qo'ng'iroq xabariga uning yozuvi biriktirildi */
  recordingReady?: boolean
  lastMessage?: {
    text: string
    createdAt: string
  }
}

// Telegram user status (online / last seen)
export interface UserStatusEvent {
  userId: string
  channelAccountId?: string
  isOnline: boolean
  lastSeen?: number
  lastSeenPeriod?: LastSeenPeriod
}

// Contact Event
export interface ContactChangedEvent {
  contactId: string
  action: 'created' | 'updated' | 'deleted'
}

// Generic Pusher Event
export type PusherEvent =
  | MessageReceivedEvent
  | MessageSentEvent
  | DealUpdatedEvent
  | LeadUpdatedEvent
  | DealStageChangedEvent
  | NotificationEvent
  | ConversationUpdatedEvent
  | ContactChangedEvent

// Pusher Channel Data (for trigger)
export interface PusherChannelData {
  channel: string
  event: string
  data: unknown
}
