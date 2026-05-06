import { prisma } from "@/lib/server/db"
import { MS_PER_DAY, MS_PER_MINUTE } from "./constants"
import type {
  DashboardFilters,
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

function getLocalYearWindow(now: Date, tzOffsetMinutes: number): { end: Date; start: Date; year: number } {
  const offsetMs = tzOffsetMinutes * MS_PER_MINUTE
  const localNow = new Date(now.getTime() - offsetMs)
  const year = localNow.getUTCFullYear()
  const start = new Date(Date.UTC(year, 0, 1) + offsetMs)
  const nextYearStart = new Date(Date.UTC(year + 1, 0, 1) + offsetMs)
  const end = new Date(nextYearStart.getTime() - 1)

  return { end, start, year }
}

function formatLocalDayKey(date: Date, tzOffsetMinutes: number): string {
  const shifted = new Date(date.getTime() - tzOffsetMinutes * MS_PER_MINUTE)
  const year = shifted.getUTCFullYear()
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0")
  const day = String(shifted.getUTCDate()).padStart(2, "0")

  return `${year}-${month}-${day}`
}

function formatLocalTime(date: Date, tzOffsetMinutes: number): string {
  const shifted = new Date(date.getTime() - tzOffsetMinutes * MS_PER_MINUTE)
  const hours = String(shifted.getUTCHours()).padStart(2, "0")
  const minutes = String(shifted.getUTCMinutes()).padStart(2, "0")

  return `${hours}:${minutes}`
}

function getNextLocalDayStart(date: Date, tzOffsetMinutes: number): Date {
  const offsetMs = tzOffsetMinutes * MS_PER_MINUTE
  const shifted = new Date(date.getTime() - offsetMs)
  return new Date(
    Date.UTC(
      shifted.getUTCFullYear(),
      shifted.getUTCMonth(),
      shifted.getUTCDate() + 1
    ) + offsetMs
  )
}

function buildEmptyYearActivities(
  yearStart: Date,
  tzOffsetMinutes: number
): Map<string, EmployeePresenceHeatmapDay> {
  const activities = new Map<string, EmployeePresenceHeatmapDay>()

  for (let cursor = new Date(yearStart); ; cursor = new Date(cursor.getTime() + MS_PER_DAY)) {
    const date = formatLocalDayKey(cursor, tzOffsetMinutes)
    activities.set(date, { date, count: 0, level: 0, pauses: [] })

    const next = new Date(cursor.getTime() + MS_PER_DAY)
    if (next.getUTCFullYear() > cursor.getUTCFullYear() + 1) {
      break
    }
    if (date.endsWith("-12-31")) {
      break
    }
  }

  return activities
}

function addWorkMinutes(
  activities: Map<string, EmployeePresenceHeatmapDay>,
  from: Date,
  to: Date,
  tzOffsetMinutes: number
): void {
  let cursor = new Date(from)

  while (cursor < to) {
    const nextDayStart = getNextLocalDayStart(cursor, tzOffsetMinutes)
    const segmentEnd = nextDayStart < to ? nextDayStart : to
    const date = formatLocalDayKey(cursor, tzOffsetMinutes)
    const activity = activities.get(date)

    if (activity) {
      const minutes = Math.max(0, Math.round((segmentEnd.getTime() - cursor.getTime()) / MS_PER_MINUTE))
      activity.count = Math.min(MAX_WORK_MINUTES_PER_DAY, activity.count + minutes)
    }

    cursor = segmentEnd
  }
}

function addPauseInterval(
  activities: Map<string, EmployeePresenceHeatmapDay>,
  from: Date,
  to: Date,
  tzOffsetMinutes: number
): void {
  let cursor = new Date(from)

  while (cursor < to) {
    const nextDayStart = getNextLocalDayStart(cursor, tzOffsetMinutes)
    const segmentEnd = nextDayStart < to ? nextDayStart : to
    const date = formatLocalDayKey(cursor, tzOffsetMinutes)
    const activity = activities.get(date)

    if (activity) {
      const minutes = Math.max(0, Math.round((segmentEnd.getTime() - cursor.getTime()) / MS_PER_MINUTE))
      if (minutes > 0) {
        activity.pauses.push({
          from: formatLocalTime(cursor, tzOffsetMinutes),
          minutes,
          to: formatLocalTime(segmentEnd, tzOffsetMinutes),
        })
      }
    }

    cursor = segmentEnd
  }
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

export async function fetchEmployeePresenceHeatmap(
  filters: DashboardFilters,
  now: Date
): Promise<EmployeePresenceHeatmapStats> {
  const safeTzOffsetMinutes = Number.isFinite(filters.tzOffsetMinutes) ? filters.tzOffsetMinutes : 0
  const { start, end, year } = getLocalYearWindow(now, safeTzOffsetMinutes)
  const intervalEnd = now < end ? now : end

  const members = (await prisma.workspaceMember.findMany({
    where: {
      workspaceId: filters.workspaceId,
      ...(filters.branchIdFilter ? { branchId: filters.branchIdFilter } : {}),
      ...(!filters.canViewAllDeals ? { userId: filters.userId } : {}),
    },
    distinct: ["userId"],
    orderBy: { createdAt: "asc" },
    select: {
      userId: true,
      user: { select: { id: true, name: true, email: true } },
    },
  })) as WorkspaceMemberPresenceRow[]

  const userIds = members.map((member) => member.userId)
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
    prisma.presenceLog.findMany({
      where: {
        workspaceId: filters.workspaceId,
        userId: { in: userIds },
        timestamp: { lt: start },
      },
      distinct: ["userId"],
      orderBy: [{ userId: "asc" }, { timestamp: "desc" }],
      select: { userId: true, action: true, timestamp: true },
    }),
  ])) as [CurrentPresenceRow[], PresenceTimelineRow[], PresenceTimelineRow[]]

  const statusByUser = new Map(currentPresences.map((presence) => [presence.userId, presence.status]))
  const priorStatusByUser = new Map(priorLogs.map((log) => [log.userId, resolveStatusFromAction(log.action)]))
  const logsByUser = groupTimelineRows(intervalLogs)

  const employees = members.map((member) => {
    const activitiesByDate = buildEmptyYearActivities(start, safeTzOffsetMinutes)
    const logs = logsByUser.get(member.userId) ?? []
    let currentStatus = priorStatusByUser.get(member.userId) ?? "OFFLINE"
    let cursor = start

    for (const log of logs) {
      if (isWorkStatus(currentStatus)) {
        addWorkMinutes(activitiesByDate, cursor, log.timestamp, safeTzOffsetMinutes)
      }
      if (currentStatus === "AWAY") {
        addPauseInterval(activitiesByDate, cursor, log.timestamp, safeTzOffsetMinutes)
      }

      currentStatus = resolveStatusFromAction(log.action)
      cursor = log.timestamp
    }

    if (isWorkStatus(currentStatus)) {
      addWorkMinutes(activitiesByDate, cursor, intervalEnd, safeTzOffsetMinutes)
    }
    if (currentStatus === "AWAY") {
      addPauseInterval(activitiesByDate, cursor, intervalEnd, safeTzOffsetMinutes)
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
