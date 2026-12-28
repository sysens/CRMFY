import { Prisma } from "@prisma/client"

import { prisma } from "@/lib/server/db"
import {
  addZonedDays,
  getZonedParts,
  startOfZonedYear,
  zonedDayKey,
} from "@/lib/server/services/analytics/time-zone"
import { MS_PER_MINUTE } from "./constants"
import type {
  EmployeePresenceHeatmapDay,
  EmployeePresenceHeatmapStats,
} from "./types"

type PresenceStatus = "ONLINE" | "AWAY" | "OFFLINE"

interface WorkspaceMemberPresenceRow {
  userId: string
  user: {
    id: string
    name: string | null
    email: string | null
  }
}

interface CurrentPresenceRow {
  userId: string
  status: PresenceStatus
}

interface PresenceTimelineRow {
  userId: string
  action: string
  timestamp: Date
}

export interface EmployeePresenceHeatmapFilters {
  workspaceId: string
  userId: string
  branchIdFilter?: string
  /** workspace:manage — barcha xodimlarning davomatini ko'rish huquqi */
  canViewAllEmployees: boolean
  timeZone: string
}

const MAX_LEVEL = 4
const MAX_WORK_MINUTES_PER_DAY = 16 * 60

function resolveStatusFromAction(action: string): PresenceStatus {
  switch (action) {
    case "CLOCK_IN":
    case "GO_AVAILABLE":
      return "ONLINE"
    case "GO_AWAY":
      return "AWAY"
    case "CLOCK_OUT":
    default:
      return "OFFLINE"
  }
}

function isWorkStatus(status: PresenceStatus): boolean {
  return status === "ONLINE" || status === "AWAY"
}

function formatLocalTime(date: Date, timeZone: string): string {
  const parts = getZonedParts(date, timeZone)
  return `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`
}

function buildYearDayKeys(yearStart: Date, nextYearStart: Date, timeZone: string): string[] {
  const keys: string[] = []
  for (let cursor = yearStart; cursor < nextYearStart; cursor = addZonedDays(cursor, 1, timeZone)) {
    keys.push(zonedDayKey(cursor, timeZone))
  }
  return keys
}

function buildEmptyYearActivities(dayKeys: string[]): Map<string, EmployeePresenceHeatmapDay> {
  return new Map(dayKeys.map((date) => [date, { date, count: 0, level: 0, pauses: [] }]))
}

function forEachLocalDaySegment(
  from: Date,
  to: Date,
  timeZone: string,
  callback: (dayKey: string, segmentStart: Date, segmentEnd: Date) => void
): void {
  let cursor = new Date(from)

  while (cursor < to) {
    const nextDayStart = addZonedDays(cursor, 1, timeZone)
    const segmentEnd = nextDayStart < to ? nextDayStart : to
    callback(zonedDayKey(cursor, timeZone), cursor, segmentEnd)
    cursor = segmentEnd
  }
}

function addWorkMinutes(
  activities: Map<string, EmployeePresenceHeatmapDay>,
  from: Date,
  to: Date,
  timeZone: string
): void {
  forEachLocalDaySegment(from, to, timeZone, (dayKey, segmentStart, segmentEnd) => {
    const activity = activities.get(dayKey)
    if (!activity) return
    const minutes = Math.max(0, Math.round((segmentEnd.getTime() - segmentStart.getTime()) / MS_PER_MINUTE))
    activity.count = Math.min(MAX_WORK_MINUTES_PER_DAY, activity.count + minutes)
  })
}

function addPauseInterval(
  activities: Map<string, EmployeePresenceHeatmapDay>,
  from: Date,
  to: Date,
  timeZone: string
): void {
  forEachLocalDaySegment(from, to, timeZone, (dayKey, segmentStart, segmentEnd) => {
    const activity = activities.get(dayKey)
    if (!activity) return
    const minutes = Math.max(0, Math.round((segmentEnd.getTime() - segmentStart.getTime()) / MS_PER_MINUTE))
    if (minutes > 0) {
      activity.pauses.push({
        from: formatLocalTime(segmentStart, timeZone),
        minutes,
        to: formatLocalTime(segmentEnd, timeZone),
      })
    }
  })
}

function applyLevels(activities: EmployeePresenceHeatmapDay[]): EmployeePresenceHeatmapDay[] {
  return activities.map((activity) => ({
    ...activity,
    level: activity.count <= 0
      ? 0
      : Math.min(MAX_LEVEL, Math.ceil((activity.count / MAX_WORK_MINUTES_PER_DAY) * MAX_LEVEL)),
  }))
}

function groupTimelineRows(rows: PresenceTimelineRow[]): Map<string, PresenceTimelineRow[]> {
  const grouped = new Map<string, PresenceTimelineRow[]>()

  for (const row of rows) {
    const current = grouped.get(row.userId)
    if (current) {
      current.push(row)
      continue
    }
    grouped.set(row.userId, [row])
  }

  return grouped
}

/**
 * Har bir xodimning yil boshigacha bo'lgan oxirgi holati — DISTINCT ON bilan
 * DB tomonda (barcha tarixiy loglarni xotiraga yuklamasdan).
 */
async function findLastLogsBefore(
  workspaceId: string,
  userIds: string[],
  before: Date
): Promise<PresenceTimelineRow[]> {
  if (userIds.length === 0) return []
  // "timestamp" — TIMESTAMP(3) (UTC qiymat); parametrni UTC devor vaqtiga o'tkazib solishtiramiz
  return prisma.$queryRaw<PresenceTimelineRow[]>(Prisma.sql`
    SELECT DISTINCT ON (p."userId") p."userId", p."action", p."timestamp"
    FROM "PresenceLog" p
    WHERE p."workspaceId" = ${workspaceId}
      AND p."userId" IN (${Prisma.join(userIds)})
      AND p."timestamp" < (${before.toISOString()}::timestamptz AT TIME ZONE 'UTC')
    ORDER BY p."userId", p."timestamp" DESC
  `)
}

export async function fetchEmployeePresenceHeatmap(
  filters: EmployeePresenceHeatmapFilters,
  now: Date
): Promise<EmployeePresenceHeatmapStats> {
  const { timeZone } = filters
  const start = startOfZonedYear(now, timeZone)
  const nextYearStart = startOfZonedYear(now, timeZone, 1)
  const year = getZonedParts(now, timeZone).year
  const intervalEnd = now < nextYearStart ? now : nextYearStart

  const members = (await prisma.workspaceMember.findMany({
    where: {
      workspaceId: filters.workspaceId,
      ...(filters.branchIdFilter ? { branchId: filters.branchIdFilter } : {}),
      // Boshqa xodimlarning davomati faqat workspace:manage huquqi bilan ko'rinadi
      ...(!filters.canViewAllEmployees ? { userId: filters.userId } : {}),
    },
    orderBy: { createdAt: "asc" },
    select: {
      userId: true,
      user: { select: { id: true, name: true, email: true } },
    },
  })) as WorkspaceMemberPresenceRow[]

  const uniqueMembers = Array.from(new Map(members.map((member) => [member.userId, member])).values())
  const userIds = uniqueMembers.map((member) => member.userId)
  if (userIds.length === 0) {
    return { year, employees: [] }
  }

  const [currentPresences, intervalLogs, priorLogs] = (await Promise.all([
    prisma.employeePresence.findMany({
      where: {
        workspaceId: filters.workspaceId,
        userId: { in: userIds },
      },
      select: { userId: true, status: true },
    }),
    prisma.presenceLog.findMany({
      where: {
        workspaceId: filters.workspaceId,
        userId: { in: userIds },
        timestamp: { gte: start, lte: intervalEnd },
      },
      orderBy: [{ userId: "asc" }, { timestamp: "asc" }],
      select: { userId: true, action: true, timestamp: true },
    }),
    findLastLogsBefore(filters.workspaceId, userIds, start),
  ])) as [CurrentPresenceRow[], PresenceTimelineRow[], PresenceTimelineRow[]]

  const statusByUser = new Map(currentPresences.map((presence) => [presence.userId, presence.status]))
  const priorStatusByUser = new Map(priorLogs.map((log) => [log.userId, resolveStatusFromAction(log.action)]))
  const logsByUser = groupTimelineRows(intervalLogs)

  // Yil kunlari bir marta hisoblanadi (Intl chaqiruvlari qimmat)
  const dayKeys = buildYearDayKeys(start, nextYearStart, timeZone)
  const employees = uniqueMembers.map((member) => {
    const activitiesByDate = buildEmptyYearActivities(dayKeys)
    const logs = logsByUser.get(member.userId) ?? []
    let currentStatus = priorStatusByUser.get(member.userId) ?? "OFFLINE"
    let cursor = start

    for (const log of logs) {
      if (isWorkStatus(currentStatus)) {
        addWorkMinutes(activitiesByDate, cursor, log.timestamp, timeZone)
      }
      if (currentStatus === "AWAY") {
        addPauseInterval(activitiesByDate, cursor, log.timestamp, timeZone)
      }

      currentStatus = resolveStatusFromAction(log.action)
      cursor = log.timestamp
    }

    if (isWorkStatus(currentStatus)) {
      addWorkMinutes(activitiesByDate, cursor, intervalEnd, timeZone)
    }
    if (currentStatus === "AWAY") {
      addPauseInterval(activitiesByDate, cursor, intervalEnd, timeZone)
    }

    const activities = applyLevels(Array.from(activitiesByDate.values()))
    const totalMinutes = activities.reduce((sum, activity) => sum + activity.count, 0)
    const name = member.user.name?.trim() || member.user.email?.trim() || "Noma'lum hodim"

    return {
      userId: member.userId,
      name,
      status: statusByUser.get(member.userId) ?? "OFFLINE",
      totalMinutes,
      activities,
    }
  })

  return {
    year,
    employees: employees.sort((left, right) => right.totalMinutes - left.totalMinutes || left.name.localeCompare(right.name)),
  }
}
