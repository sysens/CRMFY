"use client"

import { useEffect, useRef, useCallback, useState } from "react"
import PusherClient from "pusher-js"
import type { Channel } from "pusher-js"
import type {
  MessageReceivedEvent,
  DealUpdatedEvent,
  NotificationEvent,
  ConversationUpdatedEvent,
  UserStatusEvent,
} from "@/lib/types/pusher"

// Generic event data type for Pusher events (used for raw channel data)
type PusherEventData = Record<string, unknown>

interface UsePusherOptions {
  workspaceId: string | null
  onMessage?: (data: MessageReceivedEvent) => void
  onDealUpdate?: (data: DealUpdatedEvent) => void
  onNotification?: (data: NotificationEvent) => void
  onConversationUpdate?: (data: ConversationUpdatedEvent) => void
  onUserStatus?: (data: UserStatusEvent) => void
  enabled?: boolean
}

interface ConnectionState {
  isConnected: boolean
  state: "connecting" | "connected" | "disconnected" | "failed" | "unavailable"
  error: string | null
  reconnectAttempts: number
}

let globalPusher: PusherClient | null = null
let connectionState: ConnectionState = {
  isConnected: false,
  state: "disconnected",
  error: null,
  reconnectAttempts: 0,
}
const stateListeners = new Set<(state: ConnectionState) => void>()

const MAX_RECONNECT_ATTEMPTS = 5
const RECONNECT_DELAYS = [1000, 2000, 4000, 8000, 16000]

function notifyStateListeners() {
  stateListeners.forEach((listener) => listener({ ...connectionState }))
}

function getPusher(): PusherClient | null {
  if (typeof window === "undefined") return null

  const key = process.env.NEXT_PUBLIC_PUSHER_KEY
  const cluster = process.env.NEXT_PUBLIC_PUSHER_CLUSTER

  if (!key || !cluster) {
    connectionState = { ...connectionState, state: "unavailable", error: "Pusher not configured" }
    return null
  }

  if (!globalPusher) {
    globalPusher = new PusherClient(key, {
      cluster,
      authEndpoint: "/api/pusher/auth",
      enabledTransports: ["ws", "wss"],
      disabledTransports: ["xhr_streaming", "xhr_polling", "sockjs"],
      activityTimeout: 30000,
      pongTimeout: 10000,
    })

    globalPusher.connection.bind("connected", () => {
      connectionState = {
        isConnected: true,
        state: "connected",
        error: null,
        reconnectAttempts: 0,
      }
      notifyStateListeners()
    })

    globalPusher.connection.bind("disconnected", () => {
      connectionState = { ...connectionState, isConnected: false, state: "disconnected" }
      notifyStateListeners()
    })

    globalPusher.connection.bind("error", (err: { message?: string }) => {
      connectionState = {
        ...connectionState,
        isConnected: false,
        state: "failed",
        error: err?.message || "Connection error",
      }
      notifyStateListeners()
    })

    globalPusher.connection.bind("state_change", (states: { current: string; previous: string }) => {
      if (states.current === "unavailable") {
        connectionState = {
          ...connectionState,
          isConnected: false,
          state: "unavailable",
          error: "Network unavailable",
        }
        notifyStateListeners()
      }
    })
  }

  return globalPusher
}

function handleBatchedEvent<T>(data: PusherEventData, handler: (item: T) => void) {
  if (data?.batch && Array.isArray(data.items)) {
    (data.items as T[]).forEach(handler)
  } else {
    handler(data as T)
  }
}

export function usePusher({
  workspaceId,
  onMessage,
  onDealUpdate,
  onNotification,
  onConversationUpdate,
  onUserStatus,
  enabled = true,
}: UsePusherOptions) {
  const channelRef = useRef<Channel | null>(null)
  const pusherRef = useRef<PusherClient | null>(null)
  const reconnectTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const [state, setState] = useState<ConnectionState>(connectionState)

  useEffect(() => {
    const listener = (newState: ConnectionState) => setState(newState)
    stateListeners.add(listener)
    return () => {
      stateListeners.delete(listener)
    }
  }, [])

  const handlersRef = useRef({
    onMessage,
    onDealUpdate,
    onNotification,
    onConversationUpdate,
    onUserStatus,
  })
  useEffect(() => {
    handlersRef.current = {
      onMessage,
      onDealUpdate,
      onNotification,
      onConversationUpdate,
      onUserStatus,
    }
  }, [onMessage, onDealUpdate, onNotification, onConversationUpdate, onUserStatus])

  const subscribe = useCallback(() => {
    if (!workspaceId || !enabled) return

    const pusher = getPusher()
    if (!pusher) return

    pusherRef.current = pusher
    const channelName = `private-workspace-${workspaceId}`

    // Agar allaqachon shu workspacening kanaliga ulangan bo'lsak,
    // eski kanalni qayta ishlatamiz va faqat yangi handlerlarni bind qilamiz.
    let channel: Channel
    if (channelRef.current && channelRef.current.name === channelName) {
      channel = channelRef.current
    } else {
      if (channelRef.current) {
        pusher.unsubscribe(channelRef.current.name)
      }
      channel = pusher.subscribe(channelName)
      channelRef.current = channel

      channel.bind("pusher:subscription_succeeded", () => {
        connectionState = { ...connectionState, reconnectAttempts: 0 }
        notifyStateListeners()
      })

      channel.bind("pusher:subscription_error", (err: { message?: string }) => {
        console.error("Pusher subscription error:", err)
        scheduleReconnect()
      })
    }

    // Har bir hook instansiyasi o'z handlerlarini bind qiladi –
    // shunda Sidebar, Inbox va boshqa joylar parallel tinglay oladi.
    channel.bind("message.received", (data: PusherEventData) => {
      handleBatchedEvent<MessageReceivedEvent>(data, (item) => handlersRef.current.onMessage?.(item))
    })

    channel.bind("message:new", (data: PusherEventData) => {
      handleBatchedEvent<MessageReceivedEvent>(data, (item) => handlersRef.current.onMessage?.(item))
    })

    channel.bind("deal.updated", (data: PusherEventData) => {
      handleBatchedEvent<DealUpdatedEvent>(data, (item) => handlersRef.current.onDealUpdate?.(item))
    })

    channel.bind("deal:change", (data: PusherEventData) => {
      handleBatchedEvent<DealUpdatedEvent>(data, (item) => handlersRef.current.onDealUpdate?.(item))
    })

    channel.bind("deal.stage_changed", (data: PusherEventData) => {
      handleBatchedEvent<DealUpdatedEvent>(data, (item) => handlersRef.current.onDealUpdate?.(item))
    })

    channel.bind("notification", (data: PusherEventData) => {
      handleBatchedEvent<NotificationEvent>(data, (item) => handlersRef.current.onNotification?.(item))
    })

    channel.bind("conversation.updated", (data: PusherEventData) => {
      handleBatchedEvent<ConversationUpdatedEvent>(data, (item) => handlersRef.current.onConversationUpdate?.(item))
    })

    channel.bind("user.status", (data: PusherEventData) => {
      const payload = (data?.payload ?? data) as UserStatusEvent
      if (payload?.userId != null) handlersRef.current.onUserStatus?.(payload)
    })

    channel.bind("contact:change", (data: PusherEventData) => {
      handleBatchedEvent<PusherEventData>(data, () => {})
    })

    channel.bind("telegram.session_terminated", (data: PusherEventData) => {
      window.dispatchEvent(new CustomEvent("telegram.session_terminated", { detail: data }))
    })

    channel.bind("telegram.auth_code_sent", (data: PusherEventData) => {
      window.dispatchEvent(new CustomEvent("telegram.auth_code_sent", { detail: data }))
    })
  }, [workspaceId, enabled])

  const scheduleReconnect = useCallback(() => {
    if (reconnectTimeoutRef.current) {
      clearTimeout(reconnectTimeoutRef.current)
    }

    if (connectionState.reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
      connectionState = {
        ...connectionState,
        state: "failed",
        error: "Max reconnection attempts reached",
      }
      notifyStateListeners()
      return
    }

    const delay = RECONNECT_DELAYS[connectionState.reconnectAttempts] || RECONNECT_DELAYS[RECONNECT_DELAYS.length - 1]

    reconnectTimeoutRef.current = setTimeout(() => {
      connectionState = {
        ...connectionState,
        reconnectAttempts: connectionState.reconnectAttempts + 1,
        state: "connecting",
      }
      notifyStateListeners()

      if (channelRef.current && pusherRef.current) {
        pusherRef.current.unsubscribe(channelRef.current.name)
        channelRef.current = null
      }

      subscribe()
    }, delay)
  }, [subscribe])

  const unsubscribe = useCallback(() => {
    if (reconnectTimeoutRef.current) {
      clearTimeout(reconnectTimeoutRef.current)
    }
    if (channelRef.current && pusherRef.current) {
      pusherRef.current.unsubscribe(channelRef.current.name)
      channelRef.current = null
    }
  }, [])

  const reconnect = useCallback(() => {
    connectionState = { ...connectionState, reconnectAttempts: 0 }
    unsubscribe()
    subscribe()
  }, [subscribe, unsubscribe])

  useEffect(() => {
    subscribe()
    return () => unsubscribe()
  }, [subscribe, unsubscribe])

  useEffect(() => {
    const handleOnline = () => {
      if (!state.isConnected) {
        reconnect()
      }
    }

    const handleOffline = () => {
      connectionState = {
        ...connectionState,
        isConnected: false,
        state: "unavailable",
        error: "Network offline",
      }
      notifyStateListeners()
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible" && !state.isConnected) {
        reconnect()
      }
    }

    window.addEventListener("online", handleOnline)
    window.addEventListener("offline", handleOffline)
    document.addEventListener("visibilitychange", handleVisibilityChange)

    return () => {
      window.removeEventListener("online", handleOnline)
      window.removeEventListener("offline", handleOffline)
      document.removeEventListener("visibilitychange", handleVisibilityChange)
    }
  }, [state.isConnected, reconnect])

  return {
    isConnected: state.isConnected,
    state: state.state,
    error: state.error,
    reconnectAttempts: state.reconnectAttempts,
    channel: channelRef.current,
    reconnect,
  }
}

export function usePusherMessages(workspaceId: string | null, onMessage: (data: MessageReceivedEvent) => void) {
  return usePusher({
    workspaceId,
    onMessage,
    enabled: true,
  })
}

export function useRealtimeConnection() {
  const [state, setState] = useState<ConnectionState>(connectionState)

  useEffect(() => {
    const listener = (newState: ConnectionState) => setState(newState)
    stateListeners.add(listener)
    setState(connectionState)
    return () => {
      stateListeners.delete(listener)
    }
  }, [])

  return state
}

export function disconnectPusher() {
  if (globalPusher) {
    globalPusher.disconnect()
    globalPusher = null
    connectionState = {
      isConnected: false,
      state: "disconnected",
      error: null,
      reconnectAttempts: 0,
    }
    notifyStateListeners()
  }
}
