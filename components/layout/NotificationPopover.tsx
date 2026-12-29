"use client"

import { useMemo, useState } from "react"
import { Bell } from "lucide-react"
import { AnimatePresence, motion } from "framer-motion"

import {
  NotificationList,
  type StackedNotification,
} from "@/components/animate-ui/components/community/notification-list"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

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

const VISIBLE_NOTIFICATIONS = 8

interface NotificationPopoverProps {
  notifications: HeaderNotification[]
  onMarkAllAsRead: () => void
  onNotificationClick: (notification: HeaderNotification) => void
  unreadCount: number
}

function formatNotificationTime(value?: string): string {
  if (!value) return "hozir"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "hozir"
  return date.toLocaleDateString("uz-UZ", { day: "2-digit", month: "short" })
}

export function NotificationPopover({
  notifications,
  onMarkAllAsRead,
  onNotificationClick,
  unreadCount,
}: NotificationPopoverProps) {
  const [isOpen, setIsOpen] = useState(false)

  const stackedNotifications = useMemo<StackedNotification[]>(
    () =>
      notifications.slice(0, VISIBLE_NOTIFICATIONS).map((notification, index) => ({
        id: notification.key ?? notification.id ?? `${notification.type ?? "notification"}-${index}`,
        onClick: () => {
          setIsOpen(false)
          onNotificationClick(notification)
        },
        subtitle: notification.message || "Yangi bildirishnoma",
        time: formatNotificationTime(notification.ts),
        // O'qilmagan bildirishnomalar nuqta bilan belgilanadi
        title: `${notification.isRead ? "" : "• "}${notification.title || "Bildirishnoma"}`,
      })),
    [notifications, onNotificationClick]
  )

  // Ochish o'zi hammasini o'qilgan deb belgilamaydi — buning uchun alohida tugma bor,
  // aks holda bildirishnomani bosish orqali o'qilgan deb belgilash ma'nosiz bo'lardi.
  const handleToggle = () => {
    setIsOpen((current) => !current)
  }

  return (
    <div className="relative text-white">
      <Button
        onClick={handleToggle}
        size="icon"
        className="relative size-10 rounded-xl border border-neutral-800/50 bg-neutral-950/55 text-white shadow-[0_0_20px_rgba(0,0,0,0.18)] backdrop-blur-xl hover:bg-neutral-900/75"
      >
        <Bell size={16} />
        {unreadCount > 0 ? (
          <span className="absolute -right-1 -top-1 flex size-5 items-center justify-center rounded-full border border-neutral-800 bg-neutral-950 text-[10px] font-bold text-white">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        ) : null}
      </Button>

      <AnimatePresence>
        {isOpen ? (
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.95 }}
            transition={{ duration: 0.2 }}
            className={cn(
              "absolute right-0 z-50 mt-2 w-80 overflow-hidden rounded-xl border border-neutral-800/70 bg-neutral-950/82 p-3 shadow-lg backdrop-blur-xl"
            )}
          >
            <div className="mb-3 flex items-center justify-between border-b border-neutral-700/50 pb-3">
              <h3 className="text-sm font-medium">Bildirishnomalar</h3>
              <Button
                onClick={onMarkAllAsRead}
                disabled={unreadCount === 0}
                variant="ghost"
                size="sm"
                className="h-7 rounded-lg px-2 text-xs text-white/80 hover:bg-neutral-50/10 hover:text-white"
              >
                Hammasi o'qildi
              </Button>
            </div>

            {stackedNotifications.length > 0 ? (
              <NotificationList
                label="Bildirishnomalar"
                notifications={stackedNotifications}
                onViewAll={() => setIsOpen(false)}
              />
            ) : (
              <div className="rounded-2xl border border-dashed border-neutral-700/70 bg-neutral-900/70 p-8 text-center text-sm text-neutral-300">
                Yangi bildirishnoma yo'q
              </div>
            )}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  )
}
