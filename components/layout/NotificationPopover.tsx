"use client"

import { useState } from "react"
import { Bell } from "lucide-react"

import { NotificationList } from "@/components/animate-ui/components/community/notification-list"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { formatUzDate } from "@/lib/shared/uz-date"

export interface HeaderNotification {
  key?: string
  id?: string
  message?: string
  taskId?: string
  title?: string
  ts?: string
  type?: string
  link?: string
  isRead?: boolean
}

interface NotificationPopoverProps {
  notifications: HeaderNotification[]
  /** null: bundan eski bildirishnoma yo'q */
  onLoadOlder: (() => Promise<void>) | null
  onMarkAllAsRead: () => void
  onNotificationClick: (notification: HeaderNotification) => void
  unreadCount: number
}

function formatNotificationTime(value?: string): string {
  if (!value) return "hozir"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "hozir"
  const isToday = date.toDateString() === new Date().toDateString()
  return isToday
    ? date.toLocaleTimeString("uz-UZ", { hour: "2-digit", minute: "2-digit" })
    : formatUzDate(date, { time: true })
}

export function NotificationPopover({
  notifications,
  onLoadOlder,
  onMarkAllAsRead,
  onNotificationClick,
  unreadCount,
}: NotificationPopoverProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [isLoadingOlder, setIsLoadingOlder] = useState(false)

  const items = notifications.map((notification, index) => ({
    id: notification.key ?? notification.id ?? `${notification.type ?? "notification"}-${index}`,
    onClick: () => {
      setIsOpen(false)
      onNotificationClick(notification)
    },
    subtitle: notification.message || "Yangi bildirishnoma",
    time: formatNotificationTime(notification.ts),
    // O'qilmagan bildirishnomalar nuqta bilan belgilanadi
    title: `${notification.isRead ? "" : "• "}${notification.title || "Bildirishnoma"}`,
  }))

  // Ochish o'zi hammasini o'qilgan deb belgilamaydi — buning uchun alohida tugma bor,
  // aks holda bildirishnomani bosish orqali o'qilgan deb belgilash ma'nosiz bo'lardi.
  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <Button
          aria-label={unreadCount > 0 ? `Bildirishnomalar, ${unreadCount} ta o'qilmagan` : "Bildirishnomalar"}
          size="icon"
          className="relative size-10 rounded-xl border border-border/60 bg-neutral-50/75 text-neutral-950 shadow-sm backdrop-blur-xl hover:bg-neutral-200 dark:bg-neutral-900/60 dark:text-neutral-50 dark:hover:bg-neutral-800/80"
        >
          <Bell size={16} />
          {unreadCount > 0 ? (
            <span className="absolute -right-1 -top-1 flex size-5 items-center justify-center rounded-full bg-neutral-950 text-[10px] font-bold text-white dark:bg-neutral-50 dark:text-neutral-950">
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>

      <PopoverContent
        align="end"
        aria-label="Bildirishnomalar"
        sideOffset={8}
        className="w-80 rounded-xl p-3 shadow-lg"
      >
        <div className="mb-3 flex items-center justify-between border-b pb-3">
          <h3 className="text-sm font-medium">Bildirishnomalar</h3>
          <Button
            onClick={onMarkAllAsRead}
            disabled={unreadCount === 0}
            variant="ghost"
            size="sm"
            className="h-7 rounded-lg px-2 text-xs"
          >
            Hammasi o'qildi
          </Button>
        </div>

        {items.length > 0 ? (
          <div className="max-h-[60vh] space-y-2 overflow-y-auto rounded-2xl">
            <NotificationList notifications={items} />
            {onLoadOlder ? (
              <Button
                onClick={() => {
                  setIsLoadingOlder(true)
                  void onLoadOlder().finally(() => setIsLoadingOlder(false))
                }}
                disabled={isLoadingOlder}
                variant="ghost"
                size="sm"
                className="w-full text-xs"
              >
                {isLoadingOlder ? "Yuklanmoqda..." : "Eskiroqlarini ko'rsatish"}
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed p-8 text-center text-sm text-neutral-500 dark:text-neutral-400">
            Yangi bildirishnoma yo'q
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
