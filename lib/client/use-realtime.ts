"use client"

import { useEffect, useRef, useCallback, useState } from 'react'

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
    onError,
    enabled = true 
  } = options

  const eventSourceRef = useRef<EventSource | null>(null)
  const [isConnected, setIsConnected] = useState(false)
  const [lastEvent, setLastEvent] = useState<RealtimePayload | null>(null)
  const reconnectTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const reconnectAttemptsRef = useRef(0)
  const MAX_RECONNECT_ATTEMPTS = 10
  const mountedRef = useRef(true)

  const handleEvent = useCallback((event: RealtimePayload) => {
    if (!mountedRef.current) return
    
    setLastEvent(event)

    switch (event.type) {
      case 'new_message':
        onMessage?.(event)
        break
      case 'notification':
        onNotification?.(event)
        break
      case 'conversation_updated':
        onConversationUpdated?.(event)
        break
      case 'deal_updated':
        onDealUpdated?.(event)
        break
      case 'contact_updated':
        onContactUpdated?.(event)
        break
      case 'ready':
        break
    }
  }, [onMessage, onNotification, onConversationUpdated, onDealUpdated, onContactUpdated])

  const connect = useCallback(() => {
    if (!workspaceId || !enabled || !mountedRef.current) return

    if (eventSourceRef.current) {
      eventSourceRef.current.close()
    }

    const es = new EventSource('/api/realtime/stream')
    eventSourceRef.current = es

    es.onopen = () => {
      if (!mountedRef.current) return
      setIsConnected(true)
      reconnectAttemptsRef.current = 0
    }

    es.onmessage = (event) => {
      if (!mountedRef.current) return
      try {
        const data = JSON.parse(event.data) as RealtimePayload
        handleEvent(data)
      } catch (err) {
        console.error('Failed to parse SSE event:', err)
      }
    }

    es.onerror = () => {
      if (!mountedRef.current) return
      setIsConnected(false)
      es.close()
      eventSourceRef.current = null

      if (reconnectAttemptsRef.current < MAX_RECONNECT_ATTEMPTS) {
        const delay = Math.min(1000 * Math.pow(2, reconnectAttemptsRef.current), 30000)
        reconnectTimeoutRef.current = setTimeout(() => {
          if (mountedRef.current) {
            reconnectAttemptsRef.current++
            connect()
          }
        }, delay)
      } else {
        onError?.(new Error('Max reconnection attempts reached'))
      }
    }
  }, [workspaceId, enabled, handleEvent, onError])

  const disconnect = useCallback(() => {
    if (reconnectTimeoutRef.current) {
      clearTimeout(reconnectTimeoutRef.current)
      reconnectTimeoutRef.current = null
    }
    if (eventSourceRef.current) {
      eventSourceRef.current.close()
      eventSourceRef.current = null
    }
    setIsConnected(false)
  }, [])

  const reconnect = useCallback(() => {
    reconnectAttemptsRef.current = 0
    disconnect()
    connect()
  }, [disconnect, connect])

  useEffect(() => {
    mountedRef.current = true
    connect()

    return () => {
      mountedRef.current = false
      disconnect()
    }
  }, [connect, disconnect])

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
