import { prisma } from "@/lib/server/db"
import {
  PriorityStats,
  ErrorStats,
  TopDeal,
  RecentActivity,
  TargetStats,
  ForecastPoint,
  DashboardFilters,
  getPeriodBoundaries,
  buildBaseWhere,
  calcTrend,
} from "./types"

interface TrendTopDealRow {
  id: string
  title: string
  valueCents: number
  contact: {
    name: string | null
  } | null
  stage: {
    name: string | null
  } | null
}

interface TrendActivityRow {
  id: string
  action: string
  entityType: string | null
  entityId: string | null
  payload: unknown
  createdAt: Date
  user: {
    name: string | null
  } | null
}

interface TrendPriorityRow {
  priority: string
  _count: {
    id: number
  }
}

interface TrendRecentErrorRow {
  id: string
  message: string | null
  provider: string
  createdAt: Date
}

interface TrendClosedDealRow {
  createdAt: Date
  closedAt: Date | null
}

export interface TrendStatsResult {
  wonValueCents: number
  wonValueTrend: number
  totalOpenValueCents: number
  totalOpenCount: number
  totalOpenCountTrend: number
  winRate: number
  avgDealDurationDays: number
  targetStats: TargetStats | null
  topDeals: TopDeal[]
  recentActivities: RecentActivity[]
  priorityStats: PriorityStats[]
  errorStats: ErrorStats
  forecast: ForecastPoint[]
}

export async function fetchTrendStats(filters: DashboardFilters): Promise<TrendStatsResult> {
  const { start, end, prevStart, prevEnd } = getPeriodBoundaries(
    filters.period,
    filters.tzOffsetMinutes,
    filters.customStartDate,
    filters.customEndDate
  )
  const createdAtFilter = filters.period !== "all" ? { createdAt: { gte: start, lte: end } } : {}
  const closedAtFilter = filters.period !== "all" ? { closedAt: { gte: start, lte: end } } : {}
  const prevClosedAtFilter = filters.period !== "all" ? { closedAt: { gte: prevStart, lte: prevEnd } } : {}
  const prevCreatedAtFilter = filters.period !== "all" ? { createdAt: { gte: prevStart, lte: prevEnd } } : {}

  const baseWhere = buildBaseWhere(
    filters.workspaceId,
    filters.branchIdFilter,
    filters.canViewAllDeals,
    filters.userId,
    filters.pipelineIdFilter
  )
  const safeTzOffsetMinutes = Number.isFinite(filters.tzOffsetMinutes) ? filters.tzOffsetMinutes : 0
  const now = new Date()
  const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000)
  const startOfToday = new Date(now.getTime() - safeTzOffsetMinutes * 60_000)
  startOfToday.setUTCHours(0, 0, 0, 0)
  startOfToday.setTime(startOfToday.getTime() + safeTzOffsetMinutes * 60_000)

  const [aggregates, priorityStatsRaw, errorStatsData, recentActivities] = await Promise.all([
    Promise.all([
      prisma.deal.aggregate({
        where: { ...baseWhere, ...closedAtFilter, status: "won" },
        _sum: { valueCents: true },
        _count: { id: true },
      }),
      prisma.deal.aggregate({
        where: { ...baseWhere, ...prevClosedAtFilter, status: "won" },
        _sum: { valueCents: true },
      }),
      prisma.deal.count({ where: { ...baseWhere, ...closedAtFilter, status: "lost" } }),
      prisma.deal.aggregate({
        where: { ...baseWhere, ...createdAtFilter, status: "open" },
        _sum: { valueCents: true },
        _count: { id: true },
      }),
      prisma.deal.aggregate({
        where: { ...baseWhere, ...prevCreatedAtFilter, status: "open" },
        _count: { id: true },
      }),
      prisma.deal.findMany({
        where: { ...baseWhere, ...createdAtFilter, status: "open" },
        orderBy: { valueCents: "desc" },
        take: 5,
        include: { contact: { select: { name: true } }, stage: { select: { name: true } } },
      }),
      prisma.deal.findMany({
        where: { ...baseWhere, ...closedAtFilter, status: { in: ["won", "lost"] }, closedAt: { not: null } },
        select: { createdAt: true, closedAt: true },
      }),
      prisma.salesTarget.findFirst({
        where: {
          workspaceId: filters.workspaceId,
          ...(filters.period !== "all"
            ? {
                OR: [
                  { startDate: { lte: end }, endDate: { gte: start } },
                  { startDate: { lte: now }, endDate: { gte: now } },
                ],
              }
            : {
                startDate: { lte: now },
                endDate: { gte: now },
              }),
        },
        orderBy: { createdAt: "desc" },
      }),
    ]),
    prisma.deal.groupBy({
      by: ["priority"],
      where: { ...baseWhere, ...createdAtFilter, status: "open" },
      _count: { id: true },
    }),
    Promise.all([
      prisma.webhookLog.count({
        where: { workspaceId: filters.workspaceId, status: "error", createdAt: { gte: twentyFourHoursAgo } },
      }),
      prisma.webhookLog.findMany({
        where: { workspaceId: filters.workspaceId, status: "error" },
        orderBy: { createdAt: "desc" },
        take: 5,
        select: { id: true, message: true, provider: true, createdAt: true },
      }),
    ]),
    prisma.auditLog.findMany({
      where: {
        workspaceId: filters.workspaceId,
        ...(filters.period !== "all" ? { createdAt: { gte: start, lte: end } } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 10,
      include: { user: { select: { name: true } } },
    }),
  ])

  const [wonValue, prevWonValue, lostCount, totalOpenStats, prevOpenStats, topDeals, closedDeals, target] = aggregates
  const [errorCount, recentErrors] = errorStatsData

  const totalDurationMs = (closedDeals as TrendClosedDealRow[]).reduce((sum: number, deal: TrendClosedDealRow) => {
    if (!deal.closedAt) return sum
    return sum + (deal.closedAt.getTime() - deal.createdAt.getTime())
  }, 0)
  const avgDealDurationDays = closedDeals.length > 0 ? totalDurationMs / closedDeals.length / (1000 * 60 * 60 * 24) : 0

  const targetStats = target
    ? {
        targetCents: target.targetCents,
        actualCents: wonValue._sum.valueCents || 0,
        fulfillment: target.targetCents > 0 ? ((wonValue._sum.valueCents || 0) / target.targetCents) * 100 : 0,
        period: target.period,
      }
    : null

  const wonCount = wonValue._count.id || 0
  const winRate = wonCount + lostCount > 0 ? (wonCount / (wonCount + lostCount)) * 100 : 0
  const wonValueTrend = calcTrend(wonValue._sum.valueCents || 0, prevWonValue._sum.valueCents || 0)
  const totalOpenCountTrend = calcTrend(totalOpenStats._count.id || 0, prevOpenStats._count.id || 0)

  const forecast: ForecastPoint[] = []
  const forecastBase = filters.period === "all" || filters.period === "thisYear" ? new Date(startOfToday) : new Date(end)
  for (let i = 6; i >= 0; i--) {
    const d = new Date(forecastBase)
    d.setDate(d.getDate() - i)
    forecast.push({
      date: d.toISOString().slice(0, 10),
      name: d.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
      value: 0,
      won: 0,
    })
  }

  // Fill forecast with "created deals per day" for the last 7 local-days window.
  // NOTE: We can't easily groupBy day with Prisma across providers, so we aggregate in JS.
  try {
    const startOfLocalDay = (date: Date) => {
      // mirror getPeriodBoundaries() logic: shift to local, snap to 00:00 UTC, shift back
      const d = new Date(date.getTime())
      d.setTime(d.getTime() - safeTzOffsetMinutes * 60_000)
      d.setUTCHours(0, 0, 0, 0)
      d.setTime(d.getTime() + safeTzOffsetMinutes * 60_000)
      return d
    }

    const localDayKey = (dt: Date) => {
      // bucket key by user's local day
      const shifted = new Date(dt.getTime() - safeTzOffsetMinutes * 60_000)
      const y = shifted.getUTCFullYear()
      const m = String(shifted.getUTCMonth() + 1).padStart(2, "0")
      const d = String(shifted.getUTCDate()).padStart(2, "0")
      return `${y}-${m}-${d}`
    }

    const windowStart = startOfLocalDay(new Date(forecastBase.getTime() - 6 * 24 * 60 * 60 * 1000))
    const windowEnd = new Date(windowStart.getTime() + 7 * 24 * 60 * 60 * 1000 - 1)

    const [createdDeals, wonDeals] = await Promise.all([
      prisma.deal.findMany({
        where: {
          ...baseWhere,
          createdAt: { gte: windowStart, lte: windowEnd },
        },
        select: { createdAt: true },
      }),
      prisma.deal.findMany({
        where: {
          ...baseWhere,
          status: "won",
          closedAt: { gte: windowStart, lte: windowEnd },
        },
        select: { closedAt: true },
      }),
    ])

    const countsByDay = new Map<string, number>()
    for (const deal of createdDeals) {
      const key = localDayKey(deal.createdAt)
      countsByDay.set(key, (countsByDay.get(key) || 0) + 1)
    }

    const wonCountsByDay = new Map<string, number>()
    for (const deal of wonDeals) {
      if (!deal.closedAt) continue
      const key = localDayKey(deal.closedAt)
      wonCountsByDay.set(key, (wonCountsByDay.get(key) || 0) + 1)
    }

    // Map counts into forecast points in the same order we generated them
    for (let i = 0; i < forecast.length; i++) {
      const dayStart = new Date(windowStart.getTime() + i * 24 * 60 * 60 * 1000)
      const key = localDayKey(dayStart)
      forecast[i] = {
        ...forecast[i],
        value: countsByDay.get(key) || 0,
        won: wonCountsByDay.get(key) || 0,
      }
    }
  } catch {
    // If anything fails, keep the default zeros (chart will show empty)
  }

  return {
    wonValueCents: wonValue._sum.valueCents || 0,
    wonValueTrend,
    totalOpenValueCents: totalOpenStats._sum.valueCents || 0,
    totalOpenCount: totalOpenStats._count.id || 0,
    totalOpenCountTrend,
    winRate,
    avgDealDurationDays,
    targetStats,
    topDeals: (topDeals as TrendTopDealRow[]).map((deal: TrendTopDealRow) => ({
      id: deal.id,
      name: deal.title,
      valueCents: deal.valueCents,
      contactName: deal.contact?.name || "No Contact",
      stageName: deal.stage?.name || "No Stage",
    })),
    recentActivities: (recentActivities as TrendActivityRow[]).map((activity: TrendActivityRow) => ({
      id: activity.id,
      action: activity.action,
      entityType: activity.entityType || "unknown",
      entityId: activity.entityId || "unknown",
      details: activity.payload,
      createdAt: activity.createdAt,
      user: { name: activity.user?.name || "System" },
    })),
    priorityStats: (priorityStatsRaw as TrendPriorityRow[]).map((priority: TrendPriorityRow) => ({
      priority: priority.priority,
      count: priority._count.id,
    })),
    errorStats: {
      count: errorCount,
      recentErrors: (recentErrors as TrendRecentErrorRow[]).map((error: TrendRecentErrorRow) => ({
        id: error.id,
        message: error.message || "Unknown error",
        provider: error.provider,
        createdAt: error.createdAt,
      })),
    },
    forecast,
  }
}
