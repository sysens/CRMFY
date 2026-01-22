"use client"

import { useEffect, useRef, useCallback, useState } from 'react'
import { usePusher } from './use-pusher'
import type {
  MessageReceivedEvent,
  DealUpdatedEvent,
  NotificationEvent,
  ConversationUpdatedEvent
} from "@/lib/types/pusher"

export type RealtimeEventType =
  | 'new_message'
  | 'conversation_updated'
  | 'deal_updated'
  | 'contact_updated'
  | 'notification'
  | 'task_reminder'
  | 'ready'
  | 'automation.error'

export interface RealtimePayload {
  type: RealtimeEventType
  payload?: Record<string, unknown>
  ts?: number
}

type EventHandler = (event: RealtimePayload) => void

interface UseRealtimeOptions {
  onMessage?: EventHandler
  onNotification?: EventHandler
  onConversationUpdated?: EventHandler
  onDealUpdated?: EventHandler
  onContactUpdated?: EventHandler
  onError?: (error: Error) => void
  enabled?: boolean
}

export function useRealtime(workspaceId: string | undefined, options: UseRealtimeOptions = {}) {
  const {
    onMessage,
    onNotification,
    onConversationUpdated,
    onDealUpdated,
    onContactUpdated,
    enabled = true
  } = options

  const [lastEvent, setLastEvent] = useState<RealtimePayload | null>(null)

  const handlePusherMessage = useCallback((data: MessageReceivedEvent) => {
    const event: RealtimePayload = {
      type: 'new_message',
      payload: data as unknown as Record<string, unknown>,
      ts: Date.now()
    }
    setLastEvent(event)
    onMessage?.(event)
  }, [onMessage])

  const handlePusherDealUpdate = useCallback((data: DealUpdatedEvent) => {
    const event: RealtimePayload = {
      type: 'deal_updated',
      payload: data as unknown as Record<string, unknown>,
      ts: Date.now()
    }
    setLastEvent(event)
    onDealUpdated?.(event)
  }, [onDealUpdated])

  const handlePusherNotification = useCallback((data: NotificationEvent) => {
    const event: RealtimePayload = {
      type: 'notification',
      payload: data as unknown as Record<string, unknown>,
      ts: Date.now()
    }
    setLastEvent(event)
    onNotification?.(event)
  }, [onNotification])

  const handlePusherConversationUpdate = useCallback((data: ConversationUpdatedEvent) => {
    const event: RealtimePayload = {
      type: 'conversation_updated',
      payload: data as unknown as Record<string, unknown>,
      ts: Date.now()
    }
    setLastEvent(event)
    onConversationUpdated?.(event)
  }, [onConversationUpdated])

  const { isConnected, reconnect, state, error } = usePusher({
    workspaceId: workspaceId || null,
    onMessage: handlePusherMessage,
    onDealUpdate: handlePusherDealUpdate,
    onNotification: handlePusherNotification,
    onConversationUpdate: handlePusherConversationUpdate,
    enabled,
  })

  const disconnect = useCallback(() => {
    // Pusher handles disconnection automatically
  }, [])

  return {
    isConnected,
    lastEvent,
    reconnect,
    disconnect,
  }
}

export function useRealtimeNotifications(
  workspaceId: string | undefined,
  onNotification: (notification: { title: string; message: string; type: string }) => void
) {
  return useRealtime(workspaceId, {
    onNotification: (event) => {
      if (event.payload) {
        onNotification(event.payload as { title: string; message: string; type: string })
      }
    },
  })
}

export function useRealtimeMessages(
  workspaceId: string | undefined,
  onNewMessage: (data: { conversationId: string; messageId: string; preview: string }) => void
) {
  return useRealtime(workspaceId, {
    onMessage: (event) => {
      if (event.payload) {
        onNewMessage(event.payload as { conversationId: string; messageId: string; preview: string })
      }
    },
  })
}
