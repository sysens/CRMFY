import { prisma } from "@/lib/server/db"
import { logger } from "@/lib/server/logger"
import { sendRealtimeNotification } from "@/lib/server/pusher"

export interface NotificationInput {
  workspaceId: string
  userId: string
  title: string
  body: string
  type: string
  link?: string | null
  dedupeKey?: string | null
}

export type NotificationPushRow = {
  id: string
  workspaceId: string
  userId: string
  title: string
  body: string
  type: string
  link: string | null
  createdAt: Date
}

export const NOTIFICATION_PUSH_SELECT = {
  id: true,
  workspaceId: true,
  userId: true,
  title: true,
  body: true,
  type: true,
  link: true,
  createdAt: true,
} as const

// Har bir qatorning id'si boshqacha, shuning uchun har biri alohida trigger — Pusher'ni bir zumda bosib yubormaymiz.
const PUSH_CONCURRENCY = 20

/**
 * DB'da saqlangan bildirishnomalarni foydalanuvchining shaxsiy kanaliga
 * `notification` hodisasi sifatida yuboradi (client faqat shu hodisani tinglaydi).
 */
export async function pushStoredNotifications(rows: NotificationPushRow[]): Promise<void> {
  for (let index = 0; index < rows.length; index += PUSH_CONCURRENCY) {
    await Promise.all(rows.slice(index, index + PUSH_CONCURRENCY).map(pushStoredNotification))
  }
}

async function pushStoredNotification(row: NotificationPushRow): Promise<void> {
  try {
    await sendRealtimeNotification(
      row.workspaceId,
      "notification",
      {
        id: row.id,
        title: row.title,
        body: row.body,
        type: row.type,
        link: row.link ?? undefined,
        ts: row.createdAt.toISOString(),
        // Client boshqa workspace'ning bildirishnomasini shu belgi orqali tashlab yuboradi
        __rt: { traceId: row.id, workspaceId: row.workspaceId, eventType: "notification", emittedAt: Date.now() },
      },
      { userId: row.userId }
    )
  } catch (error) {
    logger.warn({ err: error, notificationId: row.id }, "[notifications] Failed to push realtime notification")
  }
}

/**
 * Bildirishnoma yaratishning yagona yo'li: DB'ga yozadi va qo'ng'iroqchaga darhol yuboradi.
 * `dedupeKey` bo'yicha takrorlari yozilmaydi va yuborilmaydi; faqat yangi qatorlar qaytadi.
 */
export async function createNotifications(data: NotificationInput[]): Promise<NotificationPushRow[]> {
  if (data.length === 0) return []

  const rows = await prisma.notification.createManyAndReturn({
    data,
    skipDuplicates: true,
    select: NOTIFICATION_PUSH_SELECT,
  })
  await pushStoredNotifications(rows)
  return rows
}
