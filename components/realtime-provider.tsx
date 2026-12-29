"use client"

import * as React from "react"

import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"
import { showSessionNotification } from "@/lib/client/session-notifications"
import { usePusher } from "@/lib/client/use-pusher"
import { playNotificationSound, showBrowserNotification, requestNotificationPermission } from "@/lib/client/sound-manager"

interface Notification {
  /** Lokal takrorlanmas kalit (DB id yoki realtime payload asosida) */
  key?: string
  id?: string
  title?: string
  message?: string
  body?: string
  description?: string
  type?: string
  taskId?: string
  ts?: string
  link?: string
  totalUnread?: number
  conversationId?: string
  isRead?: boolean
}

interface StoredNotificationDto {
  id: string
  title: string
  body: string
  type: string
  link: string | null
  isRead: boolean
  createdAt: string
}

interface RealtimeContextValue {
  connected: boolean
  notifications: Notification[]
  unreadCount: number
  markAllAsRead: () => void
  markAsRead: (notification: Notification) => void
  sendTypingIndicator: (conversationId: string, isTyping: boolean) => void
}

const MAX_NOTIFICATIONS = 50
const INITIAL_NOTIFICATIONS_LIMIT = 20
const FALLBACK_NOTIFICATION_TITLE = "Yangi bildirishnoma"

const RealtimeContext = React.createContext<RealtimeContextValue>({
  connected: false,
  notifications: [],
  unreadCount: 0,
  markAllAsRead: () => {},
  markAsRead: () => {},
  sendTypingIndicator: () => {},
})

export const useRealtime = () => React.useContext(RealtimeContext)

function normalizeNotification(input: Notification): Notification {
  return {
    ...input,
    title: input.title || FALLBACK_NOTIFICATION_TITLE,
    message: input.message || input.body || input.description || "",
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

function fromStoredNotification(row: StoredNotificationDto): Notification {
  const notification = normalizeNotification({
    id: row.id,
    title: row.title,
    body: row.body,
    type: row.type,
    link: row.link ?? undefined,
    ts: row.createdAt,
    isRead: row.isRead,
  })
  return { ...notification, key: getNotificationKey(notification) }
}

function sortByNewest(items: Notification[]): Notification[] {
  return [...items].sort((a, b) => {
    const left = a.ts ? new Date(a.ts).getTime() : 0
    const right = b.ts ? new Date(b.ts).getTime() : 0
    return (Number.isFinite(right) ? right : 0) - (Number.isFinite(left) ? left : 0)
  })
}

/** Faqat ilova ichidagi nisbiy yo'llarga ruxsat (open redirect'dan himoya) */
export function getSafeNotificationLink(link: string | undefined | null): string | null {
  if (!link || typeof link !== "string") return null
  if (!link.startsWith("/") || link.startsWith("//") || link.startsWith("/\\")) return null
  return link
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
  const notificationsRef = React.useRef<Notification[]>([])

  React.useEffect(() => {
    notificationsRef.current = notifications
  }, [notifications])

  // DB'da saqlangan bildirishnomalarni yuklash (sahifa yangilanganda ham saqlanib qoladi)
  React.useEffect(() => {
    if (!workspaceId || !userId) return
    const controller = new AbortController()

    fetch(`/api/notifications?limit=${INITIAL_NOTIFICATIONS_LIMIT}`, {
      credentials: "include",
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { notifications?: StoredNotificationDto[]; unreadCount?: number } | null) => {
        if (!data || controller.signal.aborted) return
        const stored = (data.notifications ?? []).map(fromStoredNotification)

        setNotifications((prev) => {
          const prevKeys = new Set(prev.map((item) => item.key ?? getNotificationKey(item)))
          const merged = [...prev, ...stored.filter((item) => !prevKeys.has(item.key as string))]
          return sortByNewest(merged).slice(0, MAX_NOTIFICATIONS)
        })
        for (const item of stored) {
          notificationKeysRef.current.add(item.key as string)
        }
        if (typeof data.unreadCount === "number") {
          setUnreadCount(Math.max(0, data.unreadCount))
        }
      })
      .catch(() => {})

    return () => controller.abort()
  }, [workspaceId, userId])

  const addNotification = React.useCallback((incoming: Notification) => {
    const normalized = normalizeNotification(incoming)
    const notificationKey = getNotificationKey(normalized)
    const notif: Notification = { ...normalized, key: notificationKey, isRead: false }
    const isDuplicate = notificationKeysRef.current.has(notificationKey)
    const notificationLink = getSafeNotificationLink(notif.link)

    if (!isDuplicate) {
      notificationKeysRef.current.add(notificationKey)
      setNotifications((prev) => [notif, ...prev].slice(0, MAX_NOTIFICATIONS))

      // Play notification sound for new notifications
      playNotificationSound(notif.conversationId)

      // Show browser notification when tab is not focused
      if (typeof document !== "undefined" && document.hidden) {
        showBrowserNotification(
          notif.title || FALLBACK_NOTIFICATION_TITLE,
          notif.message || "",
          notificationLink ? () => { window.location.href = notificationLink } : undefined,
          notif.conversationId,
        )
      }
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
      title: notif.title || FALLBACK_NOTIFICATION_TITLE,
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

  // Request browser notification permission on mount
  React.useEffect(() => {
    requestNotificationPermission()
  }, [])

  const syncUnreadFromResponse = React.useCallback(async (res: Response) => {
    if (!res.ok) return
    const data = (await res.json().catch(() => null)) as { unreadCount?: number } | null
    if (typeof data?.unreadCount === "number") {
      setUnreadCount(Math.max(0, data.unreadCount))
    }
  }, [])

  const markAllAsRead = React.useCallback(() => {
    setUnreadCount(0)
    setNotifications((prev) => prev.map((item) => (item.isRead ? item : { ...item, isRead: true })))
    if (!workspaceId) return

    fetchWithCsrf("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ all: true }),
    })
      .then(syncUnreadFromResponse)
      .catch(() => {})
  }, [syncUnreadFromResponse, workspaceId])

  const markAsRead = React.useCallback((notification: Notification) => {
    const key = notification.key ?? getNotificationKey(notification)
    const current = notificationsRef.current.find((item) => (item.key ?? getNotificationKey(item)) === key)
    if (!current || current.isRead) return

    setNotifications((prev) =>
      prev.map((item) => ((item.key ?? getNotificationKey(item)) === key ? { ...item, isRead: true } : item))
    )
    setUnreadCount((prev) => Math.max(0, prev - 1))

    if (!current.id || !workspaceId) return
    fetchWithCsrf("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: [current.id] }),
    })
      .then(syncUnreadFromResponse)
      .catch(() => {})
  }, [syncUnreadFromResponse, workspaceId])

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

  const contextValue = React.useMemo<RealtimeContextValue>(
    () => ({
      connected: realtime.isConnected,
      notifications,
      unreadCount,
      markAllAsRead,
      markAsRead,
      sendTypingIndicator,
    }),
    [markAllAsRead, markAsRead, notifications, realtime.isConnected, sendTypingIndicator, unreadCount]
  )

  return (
    <RealtimeContext.Provider value={contextValue}>
      {children}
    </RealtimeContext.Provider>
  )
}
