import { usePusher } from '@/lib/client/use-pusher'
import type { Message } from '@/lib/types/inbox'
import type { UserStatusEvent, ConversationUpdatedEvent } from '@/lib/types/pusher'

interface RealtimeEventPayload {
  messageId?: string
  messageIds?: string[]
  status?: Message['status']
  failureReason?: string | null
  conversationId?: string
  muted?: boolean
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
}

interface RealtimeEventData {
  type?: string
  payload?: RealtimeEventPayload
  messageId?: string
  status?: Message['status']
  conversationId?: string
  message?: RealtimeEventPayload['message']
}

interface RealtimeMessageEvent {
  conversationId: string
  messageId?: string
  muted?: boolean
  message?: RealtimeEventPayload['message']
  type?: string
}

interface UseRealtimeEventsOptions {
  onMessageReceived: (event: RealtimeMessageEvent) => void
  onMessageSent: (messageId: string, status: Message['status'], failureReason?: string | null) => void
  onConversationUpdated?: (event: ConversationUpdatedEvent) => void
  onUserStatus?: (data: UserStatusEvent) => void
  workspaceId: string | null
  userId?: string | null
  workspaceScopesEnabled?: boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function useRealtimeEvents({
  onMessageReceived,
  onMessageSent,
  onConversationUpdated,
  onUserStatus,
  workspaceId,
  userId = null,
  workspaceScopesEnabled = true,
}: UseRealtimeEventsOptions) {
  const handleMessage = (data: RealtimeEventData) => {
    const type = data?.type
    const payload = (data?.payload ?? data) as RealtimeEventPayload

    // message.sent / message.read oqimi: faqat status yangilash
    if (type === 'message.sent' || type === 'message.read' || payload?.status) {
      const bulkMessageIds = Array.isArray(payload?.messageIds)
        ? payload.messageIds.filter((id: unknown): id is string => typeof id === 'string')
        : []
      const messageId = payload?.messageId ?? data?.messageId
      const status = payload?.status ?? data?.status
      if (bulkMessageIds.length > 0 && status) {
        for (const currentMessageId of bulkMessageIds) {
          onMessageSent(currentMessageId, status)
        }
        return
      }
      if (messageId && status) {
        onMessageSent(messageId, status, payload?.failureReason)
      }
      return
    }

    const convId = payload?.conversationId ?? data?.conversationId
    if (!convId) return

    const rawMessage = payload?.message ?? data?.message
    const message = isRecord(rawMessage)
      ? (rawMessage as RealtimeEventPayload['message'])
      : undefined

    onMessageReceived({
      conversationId: convId,
      messageId: payload?.messageId ?? data?.messageId,
      muted: payload?.muted,
      message,
      type,
    })
  }

  const handleConversationUpdate = (event: ConversationUpdatedEvent) => {
    const convId = event.conversationId
    if (!convId) return

    onConversationUpdated?.(event)
    if (typeof event.unreadCount === 'number') {
      window.dispatchEvent(new CustomEvent('inbox:unread-changed'))
    }
  }

  usePusher({
    workspaceId,
    userId,
    onMessage: handleMessage,
    onConversationUpdate: handleConversationUpdate,
    onUserStatus,
    enabled: !!workspaceId,
    workspaceScopesEnabled,
  })
}
