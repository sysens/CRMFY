"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import PusherClient from "pusher-js"
import type { Channel } from "pusher-js"

import type {
  ConversationUpdatedEvent,
  DealUpdatedEvent,
  MessageReceivedEvent,
  NotificationEvent,
  UserStatusEvent,
} from "@/lib/types/pusher"

type PusherEventData = Record<string, unknown>

interface UsePusherOptions {
  workspaceId: string | null
  userId?: string | null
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

interface RealtimeTraceMeta {
  traceId: string
  workspaceId?: string
  eventType?: string
  emittedAt: number
  sourceTs?: number
}

type BoundEventHandlers = Record<string, (data: PusherEventData) => void>

let globalPusher: PusherClient | null = null
let connectionState: ConnectionState = {
  isConnected: false,
  state: "disconnected",
  error: null,
  reconnectAttempts: 0,
}

const stateListeners = new Set<(state: ConnectionState) => void>()
const seenTraceEvents = new Set<string>()
const channelRefCounts = new Map<string, number>()

const MAX_RECONNECT_ATTEMPTS = 5
const RECONNECT_DELAYS = [1000, 2000, 4000, 8000, 16000]
const SLOW_REALTIME_EVENT_MS = 800
const VERY_SLOW_REALTIME_EVENT_MS = 1500
const TRACE_DEBUG_ENABLED = process.env.NEXT_PUBLIC_REALTIME_TRACE === "1"

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function extractTraceMeta(data: PusherEventData): RealtimeTraceMeta | null {
  const trace = data.__rt
  if (!isRecord(trace)) return null
  if (typeof trace.traceId !== "string") return null
  if (typeof trace.emittedAt !== "number" || !Number.isFinite(trace.emittedAt)) return null

  const sourceTs =
    typeof trace.sourceTs === "number" && Number.isFinite(trace.sourceTs)
      ? trace.sourceTs
      : undefined

  return {
    traceId: trace.traceId,
    emittedAt: trace.emittedAt,
    sourceTs,
    workspaceId: typeof trace.workspaceId === "string" ? trace.workspaceId : undefined,
    eventType: typeof trace.eventType === "string" ? trace.eventType : undefined,
  }
}

function shouldLogTrace(traceKey: string): boolean {
  if (seenTraceEvents.has(traceKey)) return false
  seenTraceEvents.add(traceKey)

  if (seenTraceEvents.size > 5000) {
    const oldest = seenTraceEvents.values().next().value
    if (typeof oldest === "string") {
      seenTraceEvents.delete(oldest)
    }
  }

  return true
}

function observeRealtimeLatency(eventName: string, data: PusherEventData): void {
  const trace = extractTraceMeta(data)
  if (!trace) return

  const traceKey = `${eventName}:${trace.traceId}`
  if (!shouldLogTrace(traceKey)) return

  const now = Date.now()
  const serverToClientMs = now - trace.emittedAt
  const sourceToClientMs =
    typeof trace.sourceTs === "number" ? now - trace.sourceTs : undefined

  if (!TRACE_DEBUG_ENABLED && serverToClientMs < SLOW_REALTIME_EVENT_MS) {
    return
  }

  const logData = {
    event: eventName,
    traceId: trace.traceId,
    eventType: trace.eventType ?? eventName,
    workspaceId: trace.workspaceId,
    serverToClientMs,
    sourceToClientMs,
  }

  if (serverToClientMs >= VERY_SLOW_REALTIME_EVENT_MS) {
    console.warn("[realtime] slow event", logData)
    return
  }

  console.info("[realtime] event", logData)
}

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

    globalPusher.connection.bind("state_change", (states: { current: string }) => {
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
  if (Array.isArray(data.items)) {
    ;(data.items as T[]).forEach(handler)
    return
  }
  handler(data as T)
}

function incrementChannelRefCount(channelName: string): number {
  const current = channelRefCounts.get(channelName) ?? 0
  const next = current + 1
  channelRefCounts.set(channelName, next)
  return next
}

function decrementChannelRefCount(channelName: string): number {
  const current = channelRefCounts.get(channelName) ?? 0
  const next = Math.max(0, current - 1)
  if (next === 0) {
    channelRefCounts.delete(channelName)
  } else {
    channelRefCounts.set(channelName, next)
  }
  return next
}

export function usePusher({
  workspaceId,
  userId = null,
  onMessage,
  onDealUpdate,
  onNotification,
  onConversationUpdate,
  onUserStatus,
  enabled = true,
}: UsePusherOptions) {
  const pusherRef = useRef<PusherClient | null>(null)
  const subscribedChannelsRef = useRef<Set<string>>(new Set())
  const boundHandlersRef = useRef<Map<string, BoundEventHandlers>>(new Map())
  const reconnectTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const [state, setState] = useState<ConnectionState>(connectionState)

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

  useEffect(() => {
    const listener = (newState: ConnectionState) => setState(newState)
    stateListeners.add(listener)
    return () => {
      stateListeners.delete(listener)
    }
  }, [])

  const bindChannelEvents = useCallback((channel: Channel, channelName: string) => {
    const emitMessageStatusEvents = (data: PusherEventData, fallbackStatus?: "sent" | "read" | "failed") => {
      observeRealtimeLatency("message.status", data)
      const payload = (isRecord(data.payload) ? data.payload : data) as Record<string, unknown>
      const conversationId =
        typeof payload.conversationId === "string"
          ? payload.conversationId
          : undefined
      const status =
        (typeof payload.status === "string" ? payload.status : fallbackStatus) as
          | "sent"
          | "read"
          | "failed"
          | undefined

      const messageIds = Array.isArray(payload.messageIds)
        ? payload.messageIds.filter((item): item is string => typeof item === "string")
        : []

      if (messageIds.length > 0) {
        for (const messageId of messageIds) {
          handlersRef.current.onMessage?.({
            conversationId: conversationId ?? "",
            messageId,
            status,
          } as MessageReceivedEvent)
        }
        return
      }

      handleBatchedEvent<MessageReceivedEvent>(data, (item) => {
        const messageId =
          (item as unknown as Record<string, unknown>).messageId ??
          payload.messageId
        if (typeof messageId === "string") {
          handlersRef.current.onMessage?.({
            ...item,
            conversationId: item.conversationId || conversationId || "",
            messageId,
            status,
          } as MessageReceivedEvent)
        }
      })
    }

    const boundHandlers: BoundEventHandlers = {
      "message.received": (data) => {
        observeRealtimeLatency("message.received", data)
        handleBatchedEvent<MessageReceivedEvent>(data, (item) => handlersRef.current.onMessage?.(item))
      },
      "message:new": (data) => {
        observeRealtimeLatency("message:new", data)
        handleBatchedEvent<MessageReceivedEvent>(data, (item) => handlersRef.current.onMessage?.(item))
      },
      "message.created": (data) => {
        observeRealtimeLatency("message.created", data)
        handleBatchedEvent<MessageReceivedEvent>(data, (item) => handlersRef.current.onMessage?.(item))
      },
      "message.sent": (data) => emitMessageStatusEvents(data, "sent"),
      "message.read": (data) => emitMessageStatusEvents(data, "read"),
      "deal.updated": (data) => {
        observeRealtimeLatency("deal.updated", data)
        handleBatchedEvent<DealUpdatedEvent>(data, (item) => handlersRef.current.onDealUpdate?.(item))
      },
      "deal:change": (data) => {
        observeRealtimeLatency("deal:change", data)
        handleBatchedEvent<DealUpdatedEvent>(data, (item) => handlersRef.current.onDealUpdate?.(item))
      },
      "deal.stage_changed": (data) => {
        observeRealtimeLatency("deal.stage_changed", data)
        handleBatchedEvent<DealUpdatedEvent>(data, (item) => handlersRef.current.onDealUpdate?.(item))
      },
      notification: (data) => {
        observeRealtimeLatency("notification", data)
        handleBatchedEvent<NotificationEvent>(data, (item) => handlersRef.current.onNotification?.(item))
      },
      "TASK_REMINDER": (data) => {
        observeRealtimeLatency("TASK_REMINDER", data)
        handleBatchedEvent<NotificationEvent>(data, (item) => handlersRef.current.onNotification?.(item))
      },
      "conversation.updated": (data) => {
        observeRealtimeLatency("conversation.updated", data)
        handleBatchedEvent<ConversationUpdatedEvent>(data, (item) => handlersRef.current.onConversationUpdate?.(item))
      },
      conversation_updated: (data) => {
        observeRealtimeLatency("conversation_updated", data)
        handleBatchedEvent<ConversationUpdatedEvent>(data, (item) => handlersRef.current.onConversationUpdate?.(item))
      },
      "user.status": (data) => {
        observeRealtimeLatency("user.status", data)
        const payload = (data.payload ?? data) as UserStatusEvent
        if (payload?.userId != null) handlersRef.current.onUserStatus?.(payload)
      },
      "telegram.session_terminated": (data) => {
        observeRealtimeLatency("telegram.session_terminated", data)
        window.dispatchEvent(new CustomEvent("telegram.session_terminated", { detail: data }))
      },
      "telegram.auth_code_sent": (data) => {
        observeRealtimeLatency("telegram.auth_code_sent", data)
        window.dispatchEvent(new CustomEvent("telegram.auth_code_sent", { detail: data }))
      },
      "telegram.user_info_updated": (data) => {
        observeRealtimeLatency("telegram.user_info_updated", data)
        window.dispatchEvent(new CustomEvent("telegram.user_info_updated", { detail: data }))
      },
      "telegram.user_info_failed": (data) => {
        observeRealtimeLatency("telegram.user_info_failed", data)
        window.dispatchEvent(new CustomEvent("telegram.user_info_failed", { detail: data }))
      },
    }

    for (const [eventName, handler] of Object.entries(boundHandlers)) {
      channel.bind(eventName, handler)
    }

    boundHandlersRef.current.set(channelName, boundHandlers)
  }, [])

  const unbindChannelEvents = useCallback((channel: Channel, channelName: string) => {
    const boundHandlers = boundHandlersRef.current.get(channelName)
    if (!boundHandlers) return

    for (const [eventName, handler] of Object.entries(boundHandlers)) {
      channel.unbind(eventName, handler)
    }

    boundHandlersRef.current.delete(channelName)
  }, [])

  const subscribeToChannel = useCallback((channelName: string) => {
    const pusher = getPusher()
    if (!pusher) return

    pusherRef.current = pusher
    const channel = pusher.subscribe(channelName)
    incrementChannelRefCount(channelName)
    subscribedChannelsRef.current.add(channelName)

    bindChannelEvents(channel, channelName)
  }, [bindChannelEvents])

  const unsubscribeFromChannel = useCallback((channelName: string) => {
    const pusher = pusherRef.current
    if (!pusher) return

    const channel = pusher.channel(channelName)
    if (channel) {
      unbindChannelEvents(channel, channelName)
    }

    subscribedChannelsRef.current.delete(channelName)
    const remaining = decrementChannelRefCount(channelName)
    if (remaining === 0) {
      pusher.unsubscribe(channelName)
    }
  }, [unbindChannelEvents])

  const subscribe = useCallback(() => {
    if (!enabled || !workspaceId) return

    const desiredChannels = [`private-workspace-${workspaceId}`]
    if (userId) {
      desiredChannels.push(`private-user-${userId}`)
    }

    for (const existing of Array.from(subscribedChannelsRef.current)) {
      if (!desiredChannels.includes(existing)) {
        unsubscribeFromChannel(existing)
      }
    }

    for (const channelName of desiredChannels) {
      if (!subscribedChannelsRef.current.has(channelName)) {
        subscribeToChannel(channelName)
      }
    }
  }, [enabled, workspaceId, userId, subscribeToChannel, unsubscribeFromChannel])

  const unsubscribe = useCallback(() => {
    if (reconnectTimeoutRef.current) {
      clearTimeout(reconnectTimeoutRef.current)
    }
    for (const channelName of Array.from(subscribedChannelsRef.current)) {
      unsubscribeFromChannel(channelName)
    }
  }, [unsubscribeFromChannel])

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

      unsubscribe()
      subscribe()
    }, delay)
  }, [subscribe, unsubscribe])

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
      scheduleReconnect()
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
  }, [state.isConnected, reconnect, scheduleReconnect])

  return {
    isConnected: state.isConnected,
    state: state.state,
    error: state.error,
    reconnectAttempts: state.reconnectAttempts,
    reconnect,
  }
}

export function usePusherMessages(
  workspaceId: string | null,
  onMessage: (data: MessageReceivedEvent) => void
) {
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
    channelRefCounts.clear()
    connectionState = {
      isConnected: false,
      state: "disconnected",
      error: null,
      reconnectAttempts: 0,
    }
    notifyStateListeners()
  }
}
