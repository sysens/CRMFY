import { Prisma } from "@prisma/client"

import { prisma } from "@/lib/server/db"
import type {
  PresenceCurrentState,
  PresenceHistoryFilters,
  PresenceLogRecord,
  PresenceRecord,
  PresenceTimelineRecord,
} from "./presence.types"

export async function findCurrentPresence(
  workspaceId: string,
  userId: string
): Promise<PresenceRecord | null> {
  return prisma.employeePresence.findUnique({
    where: {
      workspaceId_userId: { workspaceId, userId },
    },
  })
}

export async function upsertPresence(input: {
  workspaceId: string
  userId: string
  status: PresenceCurrentState["status"]
  clockedInAt: Date | null
  clockedOutAt: Date | null
  totalMinutesToday: number
  updatedAt: Date
}): Promise<PresenceRecord> {
  return prisma.employeePresence.upsert({
    where: {
      workspaceId_userId: {
        workspaceId: input.workspaceId,
        userId: input.userId,
      },
    },
    update: {
      status: input.status,
      clockedInAt: input.clockedInAt,
      clockedOutAt: input.clockedOutAt,
      totalMinutesToday: input.totalMinutesToday,
      updatedAt: input.updatedAt,
    },
    create: {
      workspaceId: input.workspaceId,
      userId: input.userId,
      status: input.status,
      clockedInAt: input.clockedInAt,
      clockedOutAt: input.clockedOutAt,
      totalMinutesToday: input.totalMinutesToday,
    },
  })
}

export async function createPresenceLog(input: {
  workspaceId: string
  userId: string
  action: string
  timestamp: Date
  ipAddress: string | null
  userAgent: string | null
  metadata?: Prisma.InputJsonValue
}): Promise<void> {
  await prisma.presenceLog.create({
    data: {
      workspaceId: input.workspaceId,
      userId: input.userId,
      action: input.action,
      timestamp: input.timestamp,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
    },
  })
}

export async function listPresenceLogs(filters: PresenceHistoryFilters): Promise<PresenceLogRecord[]> {
  return prisma.presenceLog.findMany({
    where: {
      workspaceId: filters.workspaceId,
      ...(filters.userId ? { userId: filters.userId } : {}),
      ...buildTimestampWhere(filters.from, filters.to),
    },
    orderBy: { timestamp: "desc" },
    take: filters.limit,
    include: {
      user: {
        select: { id: true, name: true, email: true, avatarUrl: true },
      },
    },
  })
}

export async function listCurrentPresences(
  workspaceId: string,
  userId: string | null
): Promise<Array<PresenceRecord & { user: PresenceLogRecord["user"] }>> {
  return prisma.employeePresence.findMany({
    where: {
      workspaceId,
      ...(userId ? { userId } : {}),
    },
    include: {
      user: {
        select: { id: true, name: true, email: true, avatarUrl: true },
      },
    },
  })
}

export async function listIntervalLogs(input: {
  workspaceId: string
  userId: string | null
  intervalStart: Date
  intervalEnd: Date
}): Promise<PresenceTimelineRecord[]> {
  return prisma.presenceLog.findMany({
    where: {
      workspaceId: input.workspaceId,
      ...(input.userId ? { userId: input.userId } : {}),
      timestamp: {
        gte: input.intervalStart,
        lte: input.intervalEnd,
      },
    },
    orderBy: [{ userId: "asc" }, { timestamp: "asc" }],
    select: {
      userId: true,
      action: true,
      timestamp: true,
    },
  })
}

/**
 * Har bir xodimning intervaldan oldingi oxirgi logi.
 *
 * `distinct: ["userId"]` Prisma'da (nativeDistinct'siz) barcha tarixiy loglarni
 * xotiraga yuklab, keyin filtrlaydi — bu 60 soniyalik header so'rovida qimmat.
 * DISTINCT ON bilan DB tomonda har bir xodim uchun faqat bitta qator olinadi.
 */
export async function listPriorLogs(input: {
  workspaceId: string
  userId: string | null
  intervalStart: Date
}): Promise<PresenceTimelineRecord[]> {
  const userFilter = input.userId ? Prisma.sql`AND p."userId" = ${input.userId}` : Prisma.empty
  // "timestamp" — TIMESTAMP(3) (UTC qiymat); parametrni UTC devor vaqtiga o'tkazib solishtiramiz
  return prisma.$queryRaw<PresenceTimelineRecord[]>(Prisma.sql`
    SELECT DISTINCT ON (p."userId") p."userId", p."action", p."timestamp"
    FROM "PresenceLog" p
    WHERE p."workspaceId" = ${input.workspaceId}
      ${userFilter}
      AND p."timestamp" < (${input.intervalStart.toISOString()}::timestamptz AT TIME ZONE 'UTC')
    ORDER BY p."userId", p."timestamp" DESC
  `)
}

function buildTimestampWhere(from?: string, to?: string): { timestamp?: { gte?: Date; lte?: Date } } {
  if (!from && !to) {
    return {}
  }

  return {
    timestamp: {
      ...(from ? { gte: new Date(from) } : {}),
      ...(to ? { lte: new Date(to) } : {}),
    },
  }
}
