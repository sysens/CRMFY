import { prisma } from "@/lib/server/db"
import { formatZonedDateTime, zonedTimeToUtc } from "@/lib/server/services/analytics/time-zone"
import { buildTaskBaseWhere } from "./optimized-stats"
import type { TaskCalendarStats } from "./types"

/** Bir oyda ko'rsatiladigan maksimal vazifalar (kalendar uchun yetarli, xotirani himoya qiladi) */
export const TASK_CALENDAR_MONTH_LIMIT = 2000

export interface TaskCalendarFilters {
  workspaceId: string
  userId: string
  branchIdFilter?: string
  canViewAllTasks: boolean
  timeZone: string
  year: number
  /** 0-11 */
  monthIndex: number
}

/**
 * Faqat ko'rinayotgan oy (workspace timezone'ida) vazifalari — butun yil emas.
 */
export async function fetchTaskCalendarMonth(filters: TaskCalendarFilters): Promise<TaskCalendarStats & { truncated: boolean }> {
  const monthStart = zonedTimeToUtc(filters.timeZone, filters.year, filters.monthIndex + 1, 1)
  const nextMonthStart = zonedTimeToUtc(filters.timeZone, filters.year, filters.monthIndex + 2, 1)
  const taskBaseWhere = buildTaskBaseWhere(filters, { onlyOpen: false })

  const tasks = await prisma.task.findMany({
    orderBy: [{ dueAt: "asc" }, { createdAt: "asc" }],
    select: {
      createdAt: true,
      dueAt: true,
      id: true,
      isDone: true,
      title: true,
    },
    take: TASK_CALENDAR_MONTH_LIMIT + 1,
    where: {
      ...taskBaseWhere,
      dueAt: { gte: monthStart, lt: nextMonthStart },
    },
  })

  const truncated = tasks.length > TASK_CALENDAR_MONTH_LIMIT
  const visible = truncated ? tasks.slice(0, TASK_CALENDAR_MONTH_LIMIT) : tasks

  return {
    year: filters.year,
    monthIndex: filters.monthIndex,
    truncated,
    tasks: visible.map((task) => ({
      createdAt: task.createdAt.toISOString(),
      dueAt: task.dueAt.toISOString(),
      dueAtLocal: formatZonedDateTime(task.dueAt, filters.timeZone),
      id: task.id,
      isDone: task.isDone,
      title: task.title?.trim() || "Nomsiz vazifa",
    })),
  }
}
