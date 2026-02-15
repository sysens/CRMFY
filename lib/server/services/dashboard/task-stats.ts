import { prisma } from "@/lib/server/db"
import { Prisma } from "@prisma/client"
import { TaskStats, DashboardFilters } from "./types"

export async function fetchTaskStats(filters: DashboardFilters): Promise<TaskStats> {
  const safeTzOffsetMinutes = Number.isFinite(filters.tzOffsetMinutes) ? filters.tzOffsetMinutes : 0
  const now = new Date()
  const startOfToday = new Date(now.getTime() - safeTzOffsetMinutes * 60_000)
  startOfToday.setUTCHours(0, 0, 0, 0)
  startOfToday.setTime(startOfToday.getTime() + safeTzOffsetMinutes * 60_000)
  const startOfTomorrow = new Date(startOfToday)
  startOfTomorrow.setDate(startOfTomorrow.getDate() + 1)
  const startOfDayAfterTomorrow = new Date(startOfTomorrow)
  startOfDayAfterTomorrow.setDate(startOfDayAfterTomorrow.getDate() + 1)

  const taskBaseWhere: Prisma.TaskWhereInput = { workspaceId: filters.workspaceId, deletedAt: null }
  if (filters.branchIdFilter) taskBaseWhere.deal = { branchId: filters.branchIdFilter }
  if (!filters.canViewAllDeals) {
    taskBaseWhere.OR = [
      { ownerId: filters.userId },
      { assignees: { some: { id: filters.userId } } },
    ]
  }

  const [overdueCount, todayCount, tomorrowCount, totalPendingCount] = await Promise.all([
    prisma.task.count({ where: { ...taskBaseWhere, isDone: false, dueAt: { lt: startOfToday } } }),
    prisma.task.count({ where: { ...taskBaseWhere, isDone: false, dueAt: { gte: startOfToday, lt: startOfTomorrow } } }),
    prisma.task.count({ where: { ...taskBaseWhere, isDone: false, dueAt: { gte: startOfTomorrow, lt: startOfDayAfterTomorrow } } }),
    prisma.task.count({ where: { ...taskBaseWhere, isDone: false } }),
  ])

  return { overdueCount, todayCount, tomorrowCount, totalPendingCount }
}
