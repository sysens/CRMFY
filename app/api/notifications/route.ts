/**
 * Foydalanuvchi bildirishnomalari (DB'da saqlanadigan Notification yozuvlari).
 *
 * GET   – sahifalangan ro'yxat + o'qilmaganlar soni
 *         ?limit=1..50 (standart 20) &cursor=<notificationId> &unreadOnly=true
 * PATCH – o'qilgan deb belgilash: { ids: string[] } yoki { all: true }
 */

import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { badRequest, jsonSuccess } from "@/lib/server/responses"

export const dynamic = "force-dynamic"

const DEFAULT_LIMIT = 20
const MAX_LIMIT = 50

const NOTIFICATION_SELECT = {
  id: true,
  title: true,
  body: true,
  type: true,
  link: true,
  isRead: true,
  createdAt: true,
} as const

const markReadSchema = z
  .object({
    ids: z.array(z.string().trim().min(1).max(64)).min(1).max(100).optional(),
    all: z.boolean().optional(),
  })
  .refine((value) => value.all === true || (value.ids?.length ?? 0) > 0, {
    message: "ids yoki all maydoni majburiy",
  })

function parseLimit(raw: string | null): number | null {
  if (raw === null || raw.trim() === "") return DEFAULT_LIMIT
  const parsed = Number(raw)
  if (!Number.isFinite(parsed)) return null
  return Math.min(Math.max(Math.trunc(parsed), 1), MAX_LIMIT)
}

async function countUnread(workspaceId: string, userId: string): Promise<number> {
  return prisma.notification.count({
    where: { workspaceId, userId, isRead: false },
  })
}

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const url = new URL(req.url)
  const limit = parseLimit(url.searchParams.get("limit"))
  if (limit === null) {
    return badRequest("Noto'g'ri limit qiymati")
  }

  const cursor = url.searchParams.get("cursor")?.trim() || null
  const unreadOnly = url.searchParams.get("unreadOnly") === "true"
  const workspaceId = auth.workspace.id
  const userId = auth.user.id
  const ownerWhere = { workspaceId, userId }

  if (cursor) {
    // Kursor faqat shu foydalanuvchining bildirishnomasi bo'lishi mumkin
    const cursorRow = await prisma.notification.findFirst({
      where: { ...ownerWhere, id: cursor },
      select: { id: true },
    })
    if (!cursorRow) {
      return badRequest("Noto'g'ri cursor qiymati")
    }
  }

  const [rows, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: { ...ownerWhere, ...(unreadOnly ? { isRead: false } : {}) },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: NOTIFICATION_SELECT,
    }),
    countUnread(workspaceId, userId),
  ])

  const hasMore = rows.length > limit
  const notifications = hasMore ? rows.slice(0, limit) : rows

  return jsonSuccess({
    notifications,
    unreadCount,
    nextCursor: hasMore ? notifications[notifications.length - 1]?.id ?? null : null,
  })
})

export const PATCH = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const parsed = markReadSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("So'rov ma'lumotlari noto'g'ri", parsed.error.flatten() as Record<string, unknown>)
  }

  const workspaceId = auth.workspace.id
  const userId = auth.user.id
  const ids = parsed.data.all ? undefined : Array.from(new Set(parsed.data.ids ?? []))

  const result = await prisma.notification.updateMany({
    where: {
      workspaceId,
      userId,
      isRead: false,
      ...(ids ? { id: { in: ids } } : {}),
    },
    data: { isRead: true },
  })

  return jsonSuccess({
    updated: result.count,
    unreadCount: await countUnread(workspaceId, userId),
  })
})
