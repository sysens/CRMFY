"use client"

import * as React from "react"

import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"
import { showSessionNotification } from "@/lib/client/session-notifications"
import { usePusher } from "@/lib/client/use-pusher"

interface Notification {
  id?: string
  title?: string
  message?: string
  description?: string
  type?: string
  taskId?: string
  ts?: string
  link?: string
  totalUnread?: number
}

interface RealtimeContextValue {
  connected: boolean
  notifications: Notification[]
  unreadCount: number
  markAllAsRead: () => void
  sendTypingIndicator: (conversationId: string, isTyping: boolean) => void
}

const RealtimeContext = React.createContext<RealtimeContextValue>({
  connected: false,
  notifications: [],
  unreadCount: 0,
  markAllAsRead: () => {},
  sendTypingIndicator: () => {},
})

export const useRealtime = () => React.useContext(RealtimeContext)

function normalizeNotification(input: Notification): Notification {
  return {
    ...input,
    title: input.title || "New Notification",
    message: input.message || input.description || "",
  }
}

function getNotificationKey(input: Notification): string {
  if (input.id) {
    return input.id
  }

  return [
    input.type ?? "info",
    input.taskId ?? "task",
    input.ts ?? "time",
    input.title ?? "title",
    input.message ?? input.description ?? "message",
  ].join(":")
}

function mapNotificationTypeToSileo(type?: string): "success" | "error" | "warning" | "info" {
  const normalized = type?.trim().toLowerCase()
  switch (normalized) {
    case "success":
      return "success"
    case "error":
    case "danger":
      return "error"
    case "warning":
      return "warning"
    default:
      return "info"
  }
}

export function RealtimeProvider({
  children,
  workspaceId,
  userId,
}: {
  children: React.ReactNode
  workspaceId?: string
  userId?: string
}) {
  const [notifications, setNotifications] = React.useState<Notification[]>([])
  const [unreadCount, setUnreadCount] = React.useState(0)
  const notificationKeysRef = React.useRef<Set<string>>(new Set())

  const addNotification = React.useCallback((incoming: Notification) => {
    const notif = normalizeNotification(incoming)
    const notificationKey = getNotificationKey(notif)
    const isDuplicate = notificationKeysRef.current.has(notificationKey)
    const notificationLink = notif.link

    if (!isDuplicate) {
      notificationKeysRef.current.add(notificationKey)
      setNotifications((prev) => [notif, ...prev].slice(0, 50))
    }

    setUnreadCount((prev) => {
      if (typeof notif.totalUnread === "number") {
        return Math.max(0, notif.totalUnread)
      }
      return isDuplicate ? prev : prev + 1
    })

    showSessionNotification({
      key: `realtime:${notificationKey}`,
      type: mapNotificationTypeToSileo(notif.type),
      title: notif.title || "New Notification",
      description: notif.message || notif.description,
      action: notificationLink
        ? {
            label: "Ochish",
            onClick: () => {
              window.location.href = notificationLink
            },
          }
        : undefined,
    })
  }, [])

  const markAllAsRead = React.useCallback(() => {
    setUnreadCount(0)
  }, [])

  const sendTypingIndicator = React.useCallback((conversationId: string, isTyping: boolean) => {
    if (!workspaceId) return

    fetchWithCsrf("/api/pusher/typing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ conversationId, isTyping }),
    }).catch(() => {})
  }, [workspaceId])

  const realtime = usePusher({
    workspaceId: workspaceId ?? null,
    userId: userId ?? null,
    enabled: Boolean(workspaceId),
    onNotification: addNotification,
  })

  return (
    <RealtimeContext.Provider
      value={{
        connected: realtime.isConnected,
        notifications,
        unreadCount,
        markAllAsRead,
        sendTypingIndicator,
      }}
    >
      {children}
    </RealtimeContext.Provider>
  )
}
