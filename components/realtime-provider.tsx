"use client"

import * as React from "react"
import { toast } from "sonner"

import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"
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

  const addNotification = React.useCallback((incoming: Notification) => {
    const notif = normalizeNotification(incoming)
    setNotifications((prev) => [notif, ...prev].slice(0, 50))
    setUnreadCount((prev) => {
      if (typeof notif.totalUnread === "number") {
        return Math.max(0, notif.totalUnread)
      }
      return prev + 1
    })

    toast(notif.title || "New Notification", {
      description: notif.message || notif.description,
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
