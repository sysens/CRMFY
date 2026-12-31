"use client"

import * as React from "react"
import { toast } from "sonner"
import useSWR from "swr"

import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"
import { redirectIfSessionExpired } from "@/lib/client/session-expired"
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

interface StoredNotificationsResponse {
  notifications?: StoredNotificationDto[]
  unreadCount?: number
  nextCursor?: string | null
}

interface RealtimeContextValue {
  connected: boolean
  notifications: Notification[]
  unreadCount: number
  /** null: bundan eski bildirishnoma yo'q */
  loadOlderNotifications: (() => Promise<void>) | null
  markAllAsRead: () => void
  markAsRead: (notification: Notification) => void
  sendTypingIndicator: (conversationId: string, isTyping: boolean) => void
}

const STORED_NOTIFICATIONS_LIMIT = 20
/** Pusher sozlanmagan, uzilgan yoki hodisa yo'qolgan bo'lsa ham qo'ng'iroqcha shu oraliqda yangilanadi */
const NOTIFICATIONS_REFRESH_MS = 60_000
const FALLBACK_NOTIFICATION_TITLE = "Yangi bildirishnoma"

const RealtimeContext = React.createContext<RealtimeContextValue>({
  connected: false,
  notifications: [],
  unreadCount: 0,
  loadOlderNotifications: null,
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

async function fetchStoredNotifications(cursor?: string): Promise<StoredNotificationsResponse> {
  const params = new URLSearchParams({ limit: String(STORED_NOTIFICATIONS_LIMIT), ...(cursor ? { cursor } : {}) })
  const res = await fetch(`/api/notifications?${params}`, { credentials: "include" })
  // Har daqiqada so'raladi: tugagan sessiya boshqa hech narsa bosilmasa ham shu yerda seziladi
  if (res.status === 401) void redirectIfSessionExpired()
  if (!res.ok) throw new Error(`notifications ${res.status}`)
  return res.json()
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
  const [olderCursor, setOlderCursor] = React.useState<string | null>(null)
  const notificationKeysRef = React.useRef<Set<string>>(new Set())
  const notificationsRef = React.useRef<Notification[]>([])

  // useEffect kechikadi: ro'yxat chiqqan zahoti bosilgan tugma eski ro'yxatni ko'rardi
  React.useLayoutEffect(() => {
    notificationsRef.current = notifications
  }, [notifications])

  const mergeStoredNotifications = React.useCallback((data: StoredNotificationsResponse) => {
    const stored = (data.notifications ?? []).map(fromStoredNotification)

    setNotifications((prev) => {
      const merged = new Map(prev.map((item) => [item.key ?? getNotificationKey(item), item]))
      for (const item of stored) {
        const key = item.key as string
        // Shu tabda o'qilgan deb belgilangani server javobi kechiksa ham qaytib o'qilmagan bo'lib qolmasin
        merged.set(key, { ...item, isRead: item.isRead || merged.get(key)?.isRead })
      }
      return sortByNewest(Array.from(merged.values()))
    })
    for (const item of stored) {
      notificationKeysRef.current.add(item.key as string)
    }
    if (typeof data.unreadCount === "number") {
      setUnreadCount(Math.max(0, data.unreadCount))
    }
  }, [])

  const handleNewestPage = React.useCallback((data: StoredNotificationsResponse) => {
    const oldestId = data.notifications?.at(-1)?.id
    // Odatdagi yangilanishda sahifa oxiri allaqachon yuklangan: "eskiroqlari" davom etgan joyidan yuklanaveradi
    if (oldestId && !notificationKeysRef.current.has(oldestId)) setOlderCursor(data.nextCursor ?? null)
    mergeStoredNotifications(data)
  }, [mergeStoredNotifications])

  // DB — bildirishnomalarning asosiy manbai: ochilganda, tabga qaytilganda va har daqiqada qayta o'qiladi
  const { mutate: refreshNotifications } = useSWR(
    workspaceId && userId ? ["/api/notifications", workspaceId, userId] : null,
    () => fetchStoredNotifications(),
    {
      refreshInterval: NOTIFICATIONS_REFRESH_MS,
      // Providers.tsx'da global o'chirilgan; yashirin tabda refreshInterval ham to'xtab turadi
      revalidateOnFocus: true,
      onSuccess: handleNewestPage,
    }
  )

  const loadOlderNotifications = React.useCallback(async () => {
    if (!olderCursor) return
    try {
      const data = await fetchStoredNotifications(olderCursor)
      setOlderCursor(data.nextCursor ?? null)
      mergeStoredNotifications(data)
    } catch {
      toast.error("Bildirishnomalarni yuklab bo'lmadi, qayta urinib ko'ring")
    }
  }, [mergeStoredNotifications, olderCursor])

  const addNotification = React.useCallback((incoming: Notification) => {
    const normalized = normalizeNotification(incoming)
    const notificationKey = getNotificationKey(normalized)
    const notif: Notification = { ...normalized, key: notificationKey, isRead: false }
    const isDuplicate = notificationKeysRef.current.has(notificationKey)
    const notificationLink = getSafeNotificationLink(notif.link)

    if (!isDuplicate) {
      notificationKeysRef.current.add(notificationKey)
      setNotifications((prev) => [notif, ...prev])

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

  // Request browser notification permission on the first click
  React.useEffect(() => requestNotificationPermission(), [])

  /** Ekranda darhol o'qilgan bo'ladi; serverga yozilmasa `unread` kalitlar va hisob eski holiga qaytadi */
  const saveRead = React.useCallback(
    async (target: { all: true } | { ids: string[] }, unread: Set<string>, unreadTotal: number) => {
      try {
        const res = await fetchWithCsrf("/api/notifications", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(target),
        })
        if (!res.ok) throw new Error(`notifications ${res.status}`)
        const data = (await res.json().catch(() => null)) as { unreadCount?: number } | null
        if (typeof data?.unreadCount === "number") {
          setUnreadCount(Math.max(0, data.unreadCount))
        }
      } catch {
        setNotifications((prev) =>
          prev.map((item) => (unread.has(item.key ?? getNotificationKey(item)) ? { ...item, isRead: false } : item))
        )
        setUnreadCount((prev) => prev + unreadTotal)
        toast.error("Bildirishnoma o'qilgan deb saqlanmadi, qayta urinib ko'ring")
        void refreshNotifications()
      }
    },
    [refreshNotifications]
  )

  const markAllAsRead = React.useCallback(() => {
    const unread = new Set(
      notificationsRef.current.filter((item) => !item.isRead).map((item) => item.key ?? getNotificationKey(item))
    )
    setUnreadCount(0)
    setNotifications((prev) => prev.map((item) => (item.isRead ? item : { ...item, isRead: true })))
    if (!workspaceId) return

    void saveRead({ all: true }, unread, unreadCount)
  }, [saveRead, unreadCount, workspaceId])

  const markAsRead = React.useCallback((notification: Notification) => {
    const key = notification.key ?? getNotificationKey(notification)
    const current = notificationsRef.current.find((item) => (item.key ?? getNotificationKey(item)) === key)
    if (!current || current.isRead) return

    setNotifications((prev) =>
      prev.map((item) => ((item.key ?? getNotificationKey(item)) === key ? { ...item, isRead: true } : item))
    )
    setUnreadCount((prev) => Math.max(0, prev - 1))

    if (!current.id || !workspaceId) return
    void saveRead({ ids: [current.id] }, new Set([key]), 1)
  }, [saveRead, workspaceId])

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

  // Uzilish paytida kelgan bildirishnomalar Pusher'dan qayta yuborilmaydi
  React.useEffect(() => {
    if (realtime.isConnected) void refreshNotifications()
  }, [realtime.isConnected, refreshNotifications])

  const contextValue = React.useMemo<RealtimeContextValue>(
    () => ({
      connected: realtime.isConnected,
      notifications,
      unreadCount,
      loadOlderNotifications: olderCursor ? loadOlderNotifications : null,
      markAllAsRead,
      markAsRead,
      sendTypingIndicator,
    }),
    [loadOlderNotifications, markAllAsRead, markAsRead, notifications, olderCursor, realtime.isConnected, sendTypingIndicator, unreadCount]
  )

  return (
    <RealtimeContext.Provider value={contextValue}>
      {children}
    </RealtimeContext.Provider>
  )
}
