import { prisma } from "@/lib/server/db"
import { Prisma } from "@prisma/client"
import {
  DashboardFilters,
  DashboardStatsResponse,
  getPeriodBoundaries,
  buildBaseWhere,
  calcTrend,
  PipelineStats,
  StageStats,
  TaskStats,
  TargetStats,
  ForecastPoint,
} from "./types"
import {
  HOURS_24_IN_MS,
  MS_PER_DAY,
  MS_PER_MINUTE,
  DEFAULT_TOP_DEALS_LIMIT,
  DEFAULT_RECENT_ERRORS_LIMIT,
  DEFAULT_RECENT_ACTIVITIES_LIMIT,
  DEFAULT_FORECAST_DAYS,
} from "./constants"

interface DateFilters {
  createdAtFilter: Prisma.DealWhereInput
  closedAtFilter: Prisma.DealWhereInput
  prevClosedAtFilter: Prisma.DealWhereInput
  prevCreatedAtFilter: Prisma.DealWhereInput
  start: Date
  end: Date
}

function buildDateFilters(filters: DashboardFilters): DateFilters {
  const { start, end, prevStart, prevEnd } = getPeriodBoundaries(
    filters.period,
    filters.tzOffsetMinutes,
    filters.customStartDate,
    filters.customEndDate
  )

  return {
    createdAtFilter: filters.period !== "all" ? { createdAt: { gte: start, lte: end } } : {},
    closedAtFilter: filters.period !== "all" ? { closedAt: { gte: start, lte: end } } : {},
    prevClosedAtFilter: filters.period !== "all" ? { closedAt: { gte: prevStart, lte: prevEnd } } : {},
    prevCreatedAtFilter: filters.period !== "all" ? { createdAt: { gte: prevStart, lte: prevEnd } } : {},
    start,
    end,
  }
}

async function fetchTaskStats(filters: DashboardFilters): Promise<TaskStats> {
  const safeTzOffsetMinutes = Number.isFinite(filters.tzOffsetMinutes) ? filters.tzOffsetMinutes : 0
  const now = new Date()
  const startOfToday = new Date(now.getTime() - safeTzOffsetMinutes * MS_PER_MINUTE)
  startOfToday.setUTCHours(0, 0, 0, 0)
  startOfToday.setTime(startOfToday.getTime() + safeTzOffsetMinutes * MS_PER_MINUTE)
  
  const endOfToday = new Date(startOfToday)
  endOfToday.setUTCHours(23, 59, 59, 999)
  
  const startOfTomorrow = new Date(startOfToday.getTime() + MS_PER_DAY)
  const endOfTomorrow = new Date(startOfTomorrow)
  endOfTomorrow.setUTCHours(23, 59, 59, 999)

  const where: Prisma.TaskWhereInput = {
    workspaceId: filters.workspaceId,
    deletedAt: null,
    isDone: false,
  }
  if (filters.branchIdFilter) {
    where.deal = { branchId: filters.branchIdFilter }
  }
  if (!filters.canViewAllDeals) {
    where.OR = [
      { ownerId: filters.userId },
      { assignees: { some: { id: filters.userId } } },
    ]
  }

  const tasks = await prisma.task.findMany({
    where,
    select: { dueAt: true, isDone: true },
  })

  let overdueCount = 0
  let todayCount = 0
  let tomorrowCount = 0

  for (const task of tasks) {
    if (task.dueAt) {
      const dueTime = task.dueAt.getTime()
      if (dueTime < now.getTime()) {
        overdueCount++
      } else if (dueTime >= startOfToday.getTime() && dueTime <= endOfToday.getTime()) {
        todayCount++
      } else if (dueTime >= startOfTomorrow.getTime() && dueTime <= endOfTomorrow.getTime()) {
        tomorrowCount++
      }
    }
  }

  return {
    overdueCount,
    todayCount,
    tomorrowCount,
    totalPendingCount: tasks.length,
  }
}

interface DealGroupStats {
  managers: Map<string | null, { count: number; valueCents: bigint }>
  leadSources: Map<string | null, { count: number; valueCents: bigint }>
  branches: Map<string | null, { count: number; valueCents: bigint }>
  priorities: Map<string, number>
  stages: Map<string, { count: number; valueCents: bigint; pipelineId: string }>
}

async function fetchDealGroupStats(
  baseWhere: Prisma.DealWhereInput,
  createdAtFilter: Prisma.DealWhereInput
): Promise<DealGroupStats> {
  const deals = await prisma.deal.findMany({
    where: { ...baseWhere, ...createdAtFilter },
    select: {
      ownerId: true,
      leadSourceId: true,
      branchId: true,
      priority: true,
      stageId: true,
      pipelineId: true,
      valueCents: true,
      status: true,
    },
  })

  const managers = new Map<string | null, { count: number; valueCents: bigint }>()
  const leadSources = new Map<string | null, { count: number; valueCents: bigint }>()
  const branches = new Map<string | null, { count: number; valueCents: bigint }>()
  const priorities = new Map<string, number>()
  const stages = new Map<string, { count: number; valueCents: bigint; pipelineId: string }>()

  for (const deal of deals) {
    if (deal.status === "open") {
      const existing = managers.get(deal.ownerId) || { count: 0, valueCents: BigInt(0) }
      managers.set(deal.ownerId, { 
        count: existing.count + 1, 
        valueCents: existing.valueCents + BigInt(deal.valueCents || 0) 
      })

      const srcExisting = leadSources.get(deal.leadSourceId) || { count: 0, valueCents: BigInt(0) }
      leadSources.set(deal.leadSourceId, { 
        count: srcExisting.count + 1, 
        valueCents: srcExisting.valueCents + BigInt(deal.valueCents || 0) 
      })

      const branchExisting = branches.get(deal.branchId) || { count: 0, valueCents: BigInt(0) }
      branches.set(deal.branchId, { 
        count: branchExisting.count + 1, 
        valueCents: branchExisting.valueCents + BigInt(deal.valueCents || 0) 
      })

      const prioKey = deal.priority || "none"
      priorities.set(prioKey, (priorities.get(prioKey) || 0) + 1)
    }

    const stageExisting = stages.get(deal.stageId) || { count: 0, valueCents: BigInt(0), pipelineId: deal.pipelineId }
    stages.set(deal.stageId, {
      count: stageExisting.count + 1,
      valueCents: stageExisting.valueCents + BigInt(deal.valueCents || 0),
      pipelineId: deal.pipelineId,
    })
  }

  return { managers, leadSources, branches, priorities, stages }
}

async function fetchManagerStatsFromGrouped(
  groupedStats: DealGroupStats,
  workspaceId: string,
  branchIdFilter?: string,
  canViewAllDeals: boolean = true,
  userId?: string
) {
  if (!canViewAllDeals && userId) {
    const member = await prisma.workspaceMember.findFirst({
      where: {
        workspaceId,
        userId,
        ...(branchIdFilter ? { branchId: branchIdFilter } : {}),
      },
      select: {
        userId: true,
        user: { select: { id: true, name: true } },
      },
    })

    if (!member) return []

    const stats = groupedStats.managers.get(member.userId)
    return [
      {
        id: member.user.id,
        name: member.user.name || "Unknown",
        dealCount: stats?.count || 0,
        totalValueCents: Number(stats?.valueCents || 0),
      },
    ]
  }

  const members = await prisma.workspaceMember.findMany({
    where: {
      workspaceId,
      ...(branchIdFilter ? { branchId: branchIdFilter } : {}),
    },
    select: {
      userId: true,
      user: { select: { id: true, name: true } },
    },
  })

  return members
    .map((member) => {
      const stats = groupedStats.managers.get(member.userId)
      return {
        id: member.user.id,
        name: member.user.name || "Unknown",
        dealCount: stats?.count || 0,
        totalValueCents: Number(stats?.valueCents || 0),
      }
    })
    .sort((a, b) => b.totalValueCents - a.totalValueCents)
}

async function fetchLeadSourceStatsFromGrouped(
  groupedStats: DealGroupStats,
  workspaceId: string,
  canViewAllDeals: boolean = true
) {
  const visibleSourceIds = Array.from(groupedStats.leadSources.keys()).filter(
    (id): id is string => Boolean(id)
  )

  if (!canViewAllDeals) {
    if (visibleSourceIds.length === 0) return []

    const visibleSources = await prisma.leadSource.findMany({
      where: {
        workspaceId,
        id: { in: visibleSourceIds },
      },
      select: { id: true, name: true },
    })

    return visibleSources
      .map((source) => {
        const stats = groupedStats.leadSources.get(source.id)
        return {
          id: source.id,
          name: source.name,
          dealCount: stats?.count || 0,
          totalValueCents: Number(stats?.valueCents || 0),
        }
      })
      .sort((a, b) => b.totalValueCents - a.totalValueCents)
  }

  const sources = await prisma.leadSource.findMany({
    where: { workspaceId },
    select: { id: true, name: true },
  })

  return sources
    .map((source) => {
      const stats = groupedStats.leadSources.get(source.id)
      return {
        id: source.id,
        name: source.name,
        dealCount: stats?.count || 0,
        totalValueCents: Number(stats?.valueCents || 0),
      }
    })
    .sort((a, b) => b.totalValueCents - a.totalValueCents)
}

async function fetchBranchStatsFromGrouped(
  workspaceId: string,
  groupedStats: DealGroupStats,
  wonByBranch: Map<string | null, bigint>,
  canViewAllDeals: boolean = true
) {
  const visibleBranchIds = Array.from(
    new Set([
      ...Array.from(groupedStats.branches.keys()),
      ...Array.from(wonByBranch.keys()),
    ])
  ).filter((id): id is string => Boolean(id))

  const allBranches = await prisma.branch.findMany({
    where: {
      workspaceId,
      ...(canViewAllDeals ? {} : { id: { in: visibleBranchIds } }),
    },
    select: { id: true, name: true },
  })
  
  return {
    allBranches,
    branches: allBranches.map((branch) => {
      const stats = groupedStats.branches.get(branch.id)
      return {
        id: branch.id,
        name: branch.name,
        dealCount: stats?.count || 0,
        totalValueCents: Number(stats?.valueCents || 0),
        wonValueCents: Number(wonByBranch.get(branch.id) || 0),
      }
    }),
  }
}

async function fetchPipelineStatsFromGrouped(
  workspaceId: string,
  pipelineIdFilter: string | undefined,
  groupedStats: DealGroupStats,
  canViewAllDeals: boolean = true
): Promise<{ pipelineStats: PipelineStats[]; allPipelines: { id: string; name: string }[] }> {
  const pipelinesWhere: { workspaceId: string; id?: string } = { workspaceId }
  if (pipelineIdFilter) pipelinesWhere.id = pipelineIdFilter

  const visiblePipelineIds = Array.from(
    new Set(Array.from(groupedStats.stages.values()).map((value) => value.pipelineId))
  ).filter((id): id is string => Boolean(id))

  const [pipelines, allPipelinesList] = await Promise.all([
    prisma.pipeline.findMany({
      where: pipelinesWhere,
      include: { stages: { orderBy: { order: "asc" } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.pipeline.findMany({
      where: {
        workspaceId,
        ...(canViewAllDeals ? {} : { id: { in: visiblePipelineIds } }),
      },
      select: { id: true, name: true },
      orderBy: { createdAt: "asc" },
    }),
  ])

  const allPipelines = allPipelinesList.map((p) => ({ id: p.id, name: p.name }))
  const pipelineStats: PipelineStats[] = pipelines.map((pipeline) => {
    const stages: StageStats[] = pipeline.stages.map((stage) => {
      const s = groupedStats.stages.get(stage.id) || { count: 0, valueCents: BigInt(0), pipelineId: pipeline.id }
      return {
        stageId: stage.id,
        stageName: stage.name,
        stageColor: stage.color,
        stageOrder: stage.order,
        count: s.count,
        totalValueCents: Number(s.valueCents),
      }
    })

    return {
      pipelineId: pipeline.id,
      pipelineName: pipeline.name,
      totalValueCents: stages.reduce((sum, s) => sum + s.totalValueCents, 0),
      dealCount: stages.reduce((sum, s) => sum + s.count, 0),
      stages,
    }
  })

  return { pipelineStats, allPipelines }
}

interface DealAggregates {
  wonCount: number
  wonValueCents: bigint
  lostCount: number
  openCount: number
  openValueCents: bigint
  wonByBranch: Map<string | null, bigint>
  closedDeals: { createdAt: Date; closedAt: Date }[]
}

async function fetchDealAggregates(
  baseWhere: Prisma.DealWhereInput,
  createdAtFilter: Prisma.DealWhereInput,
  closedAtFilter: Prisma.DealWhereInput
): Promise<DealAggregates> {
  const [wonDeals, lostDeals, openDeals] = await Promise.all([
    prisma.deal.findMany({
      where: { ...baseWhere, ...closedAtFilter, status: "won" },
      select: { valueCents: true, branchId: true, createdAt: true, closedAt: true },
    }),
    prisma.deal.count({ where: { ...baseWhere, ...closedAtFilter, status: "lost" } }),
    prisma.deal.findMany({
      where: { ...baseWhere, ...createdAtFilter, status: "open" },
      select: { valueCents: true },
    }),
  ])

  const wonByBranch = new Map<string | null, bigint>()
  let wonValueCents = BigInt(0)
  const closedDeals: { createdAt: Date; closedAt: Date }[] = []

  for (const deal of wonDeals) {
    wonValueCents += BigInt(deal.valueCents || 0)
    const existing = wonByBranch.get(deal.branchId) || BigInt(0)
    wonByBranch.set(deal.branchId, existing + BigInt(deal.valueCents || 0))
    if (deal.closedAt) {
      closedDeals.push({ createdAt: deal.createdAt, closedAt: deal.closedAt })
    }
  }

  let openValueCents = BigInt(0)
  for (const deal of openDeals) {
    openValueCents += BigInt(deal.valueCents || 0)
  }

  return {
    wonCount: wonDeals.length,
    wonValueCents,
    lostCount: lostDeals,
    openCount: openDeals.length,
    openValueCents,
    wonByBranch,
    closedDeals,
  }
}

async function fetchPrevPeriodStats(
  baseWhere: Prisma.DealWhereInput,
  prevClosedAtFilter: Prisma.DealWhereInput,
  prevCreatedAtFilter: Prisma.DealWhereInput
) {
  const [prevWonAgg, prevOpenCount] = await Promise.all([
    prisma.deal.aggregate({
      where: { ...baseWhere, ...prevClosedAtFilter, status: "won" },
      _sum: { valueCents: true },
    }),
    prisma.deal.count({
      where: { ...baseWhere, ...prevCreatedAtFilter, status: "open" },
    }),
  ])

  return {
    prevWonValueCents: Number(prevWonAgg._sum.valueCents || 0),
    prevOpenCount,
  }
}

async function fetchErrorStats(
  workspaceId: string,
  twentyFourHoursAgo: Date,
  canViewAllDeals: boolean
) {
  if (!canViewAllDeals) {
    return { count: 0, recentErrors: [] as { id: string; message: string; provider: string; createdAt: Date }[] }
  }

  const [errorCount, recentErrors] = await Promise.all([
    prisma.webhookLog.count({
      where: { workspaceId, status: "error", createdAt: { gte: twentyFourHoursAgo } },
    }),
    prisma.webhookLog.findMany({
      where: { workspaceId, status: "error" },
      orderBy: { createdAt: "desc" },
      take: DEFAULT_RECENT_ERRORS_LIMIT,
      select: { id: true, message: true, provider: true, createdAt: true },
    }),
  ])

  return {
    count: errorCount,
    recentErrors: recentErrors.map((e) => ({
      id: e.id,
      message: e.message || "Unknown error",
      provider: e.provider,
      createdAt: e.createdAt,
    })),
  }
}

async function fetchRecentActivities(
  workspaceId: string,
  period: string,
  start: Date,
  end: Date,
  canViewAllDeals: boolean,
  userId: string
) {
  const activities = await prisma.auditLog.findMany({
    where: {
      workspaceId,
      ...(period !== "all" ? { createdAt: { gte: start, lte: end } } : {}),
      ...(!canViewAllDeals ? { userId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: DEFAULT_RECENT_ACTIVITIES_LIMIT,
    include: { user: { select: { name: true } } },
  })

  return activities.map((a) => ({
    id: a.id,
    action: a.action,
    entityType: a.entityType || "unknown",
    entityId: a.entityId || "unknown",
    details: a.payload,
    createdAt: a.createdAt,
    user: { name: a.user?.name || "System" },
  }))
}

async function fetchTopDeals(
  baseWhere: Prisma.DealWhereInput,
  createdAtFilter: Prisma.DealWhereInput
) {
  const topDeals = await prisma.deal.findMany({
    where: { ...baseWhere, ...createdAtFilter, status: "open" },
    orderBy: { valueCents: "desc" },
    take: DEFAULT_TOP_DEALS_LIMIT,
    include: { contact: { select: { name: true } }, stage: { select: { name: true } } },
  })

  return topDeals.map((d) => ({
    id: d.id,
    name: d.title,
    valueCents: d.valueCents,
    contactName: d.contact?.name || "No Contact",
    stageName: d.stage?.name || "No Stage",
  }))
}

async function fetchTargetStats(
  workspaceId: string,
  period: string,
  start: Date,
  end: Date,
  now: Date,
  wonValueCents: number
): Promise<TargetStats | null> {
  const target = await prisma.salesTarget.findFirst({
    where: {
      workspaceId,
      ...(period !== "all"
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
  })

  if (!target) return null

  return {
    targetCents: target.targetCents,
    actualCents: wonValueCents,
    fulfillment: target.targetCents > 0 ? (wonValueCents / target.targetCents) * 100 : 0,
    period: target.period,
  }
}

function calculateAvgDealDuration(closedDeals: { createdAt: Date; closedAt: Date }[]): number {
  if (closedDeals.length === 0) return 0
  const totalDurationMs = closedDeals.reduce((sum, d) => {
    return sum + (d.closedAt.getTime() - d.createdAt.getTime())
  }, 0)
  return totalDurationMs / closedDeals.length / MS_PER_DAY
}

function generateForecast(period: string, startOfToday: Date, end: Date): ForecastPoint[] {
  const forecast: ForecastPoint[] = []
  const forecastBase = period === "all" || period === "thisYear" ? new Date(startOfToday) : new Date(end)
  
  for (let i = DEFAULT_FORECAST_DAYS - 1; i >= 0; i--) {
    const d = new Date(forecastBase)
    d.setDate(d.getDate() - i)
    forecast.push({ name: d.toLocaleDateString("en-US", { weekday: "short" }), value: 0 })
  }
  
  return forecast
}

async function fillForecastValues(
  forecast: ForecastPoint[],
  filters: DashboardFilters,
  baseWhere: Prisma.DealWhereInput,
  forecastBase: Date
): Promise<ForecastPoint[]> {
  const safeTzOffsetMinutes = Number.isFinite(filters.tzOffsetMinutes) ? filters.tzOffsetMinutes : 0

  const startOfLocalDay = (date: Date) => {
    const d = new Date(date.getTime())
    d.setTime(d.getTime() - safeTzOffsetMinutes * 60_000)
    d.setUTCHours(0, 0, 0, 0)
    d.setTime(d.getTime() + safeTzOffsetMinutes * 60_000)
    return d
  }

  const localDayKey = (dt: Date) => {
    const shifted = new Date(dt.getTime() - safeTzOffsetMinutes * 60_000)
    const y = shifted.getUTCFullYear()
    const m = String(shifted.getUTCMonth() + 1).padStart(2, "0")
    const d = String(shifted.getUTCDate()).padStart(2, "0")
    return `${y}-${m}-${d}`
  }

  const windowStart = startOfLocalDay(new Date(forecastBase.getTime() - (DEFAULT_FORECAST_DAYS - 1) * MS_PER_DAY))
  const windowEnd = new Date(windowStart.getTime() + DEFAULT_FORECAST_DAYS * MS_PER_DAY - 1)

  const deals = await prisma.deal.findMany({
    where: {
      ...baseWhere,
      createdAt: { gte: windowStart, lte: windowEnd },
    },
    select: { createdAt: true },
  })

  const countsByDay = new Map<string, number>()
  for (const deal of deals) {
    const key = localDayKey(deal.createdAt)
    countsByDay.set(key, (countsByDay.get(key) || 0) + 1)
  }

  const result: ForecastPoint[] = [...forecast]
  for (let i = 0; i < result.length; i++) {
    const dayStart = new Date(windowStart.getTime() + i * MS_PER_DAY)
    const key = localDayKey(dayStart)
    result[i] = { ...result[i], value: countsByDay.get(key) || 0 }
  }

  return result
}

export async function fetchDashboardStatsOptimized(filters: DashboardFilters): Promise<DashboardStatsResponse> {
  const dateFilters = buildDateFilters(filters)
  const { createdAtFilter, closedAtFilter, prevClosedAtFilter, prevCreatedAtFilter, start, end } = dateFilters

  const baseWhere = buildBaseWhere(
    filters.workspaceId,
    filters.branchIdFilter,
    filters.canViewAllDeals,
    filters.userId,
    filters.pipelineIdFilter
  )

  const now = new Date()
  const twentyFourHoursAgo = new Date(Date.now() - HOURS_24_IN_MS)
  const safeTzOffsetMinutes = Number.isFinite(filters.tzOffsetMinutes) ? filters.tzOffsetMinutes : 0
  const startOfToday = new Date(now.getTime())
  startOfToday.setTime(startOfToday.getTime() - safeTzOffsetMinutes * MS_PER_MINUTE)
  startOfToday.setUTCHours(0, 0, 0, 0)
  startOfToday.setTime(startOfToday.getTime() + safeTzOffsetMinutes * MS_PER_MINUTE)

  const [
    groupedStats,
    dealAggregates,
    prevPeriodStats,
    tasks,
    errorStats,
    recentActivities,
    topDeals,
  ] = await Promise.all([
    fetchDealGroupStats(baseWhere, createdAtFilter),
    fetchDealAggregates(baseWhere, createdAtFilter, closedAtFilter),
    fetchPrevPeriodStats(baseWhere, prevClosedAtFilter, prevCreatedAtFilter),
    fetchTaskStats(filters),
    fetchErrorStats(filters.workspaceId, twentyFourHoursAgo, filters.canViewAllDeals),
    fetchRecentActivities(
      filters.workspaceId,
      filters.period,
      start,
      end,
      filters.canViewAllDeals,
      filters.userId
    ),
    fetchTopDeals(baseWhere, createdAtFilter),
  ])

  const [
    { pipelineStats, allPipelines },
    managers,
    leadSources,
    branchData,
  ] = await Promise.all([
    fetchPipelineStatsFromGrouped(
      filters.workspaceId,
      filters.pipelineIdFilter,
      groupedStats,
      filters.canViewAllDeals
    ),
    fetchManagerStatsFromGrouped(
      groupedStats,
      filters.workspaceId,
      filters.branchIdFilter,
      filters.canViewAllDeals,
      filters.userId
    ),
    fetchLeadSourceStatsFromGrouped(groupedStats, filters.workspaceId, filters.canViewAllDeals),
    fetchBranchStatsFromGrouped(
      filters.workspaceId,
      groupedStats,
      dealAggregates.wonByBranch,
      filters.canViewAllDeals
    ),
  ])

  const wonValueCents = Number(dealAggregates.wonValueCents)
  const winRate = dealAggregates.wonCount + dealAggregates.lostCount > 0 
    ? (dealAggregates.wonCount / (dealAggregates.wonCount + dealAggregates.lostCount)) * 100 
    : 0
  const wonValueTrend = calcTrend(wonValueCents, prevPeriodStats.prevWonValueCents)
  const totalOpenCountTrend = calcTrend(dealAggregates.openCount, prevPeriodStats.prevOpenCount)

  const avgDealDurationDays = calculateAvgDealDuration(dealAggregates.closedDeals)
  const forecastBase = filters.period === "all" || filters.period === "thisYear" ? new Date(startOfToday) : new Date(end)
  const forecast = await fillForecastValues(
    generateForecast(filters.period, startOfToday, end),
    filters,
    baseWhere,
    forecastBase
  )
  const targetStats = await fetchTargetStats(
    filters.workspaceId, 
    filters.period, 
    start, 
    end, 
    now, 
    wonValueCents
  )

  const priorityStats = Array.from(groupedStats.priorities.entries()).map(([priority, count]) => ({
    priority,
    count,
  }))

  return {
    pipelines: pipelineStats,
    allPipelines,
    allBranches: branchData.allBranches,
    tasks,
    managers,
    leadSources,
    forecast,
    branches: branchData.branches,
    priorityStats,
    errorStats,
    wonValueCents,
    wonValueTrend,
    totalOpenValueCents: Number(dealAggregates.openValueCents),
    totalOpenCount: dealAggregates.openCount,
    totalOpenCountTrend,
    winRate,
    avgDealDurationDays,
    targetStats,
    topDeals,
    recentActivities,
  }
}
