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

async function fetchTaskStatsOptimized(workspaceId: string, tzOffsetMinutes: number): Promise<TaskStats> {
  const now = new Date()
  const startOfToday = new Date(now.getTime() - tzOffsetMinutes * MS_PER_MINUTE)
  startOfToday.setUTCHours(0, 0, 0, 0)
  startOfToday.setTime(startOfToday.getTime() + tzOffsetMinutes * MS_PER_MINUTE)
  
  const endOfToday = new Date(startOfToday)
  endOfToday.setUTCHours(23, 59, 59, 999)
  
  const startOfTomorrow = new Date(startOfToday.getTime() + MS_PER_DAY)
  const endOfTomorrow = new Date(startOfTomorrow)
  endOfTomorrow.setUTCHours(23, 59, 59, 999)

  const result = await prisma.$queryRaw<Array<{
    overdue: bigint
    today: bigint
    tomorrow: bigint
    total_pending: bigint
  }>>`
    SELECT
      COUNT(CASE WHEN "dueDate" < ${now} AND status != 'completed' THEN 1 END) as overdue,
      COUNT(CASE WHEN "dueDate" >= ${startOfToday} AND "dueDate" <= ${endOfToday} AND status != 'completed' THEN 1 END) as today,
      COUNT(CASE WHEN "dueDate" >= ${startOfTomorrow} AND "dueDate" <= ${endOfTomorrow} AND status != 'completed' THEN 1 END) as tomorrow,
      COUNT(CASE WHEN status != 'completed' THEN 1 END) as total_pending
    FROM "Task"
    WHERE "workspaceId" = ${workspaceId} AND "deletedAt" IS NULL
  `

  const row = result[0] || { overdue: BigInt(0), today: BigInt(0), tomorrow: BigInt(0), total_pending: BigInt(0) }
  
  return {
    overdueCount: Number(row.overdue),
    todayCount: Number(row.today),
    tomorrowCount: Number(row.tomorrow),
    totalPendingCount: Number(row.total_pending),
  }
}

async function fetchManagerStats(
  baseWhere: Prisma.DealWhereInput,
  createdAtFilter: Prisma.DealWhereInput
) {
  const grouped = await prisma.deal.groupBy({
    by: ["ownerId"],
    where: { ...baseWhere, ...createdAtFilter },
    _count: { id: true },
    _sum: { valueCents: true },
  })
  
  const ownerIds = grouped.map((g) => g.ownerId).filter((id): id is string => !!id)
  const users = ownerIds.length 
    ? await prisma.user.findMany({ where: { id: { in: ownerIds } }, select: { id: true, name: true } }) 
    : []
  const userMap = new Map(users.map((u) => [u.id, u.name]))
  
  return grouped.map((g) => ({
    id: g.ownerId || "unassigned",
    name: g.ownerId ? userMap.get(g.ownerId) || "Unknown" : "Unassigned",
    dealCount: g._count.id,
    totalValueCents: g._sum.valueCents || 0,
  }))
}

async function fetchLeadSourceStats(
  baseWhere: Prisma.DealWhereInput,
  createdAtFilter: Prisma.DealWhereInput
) {
  const grouped = await prisma.deal.groupBy({
    by: ["leadSourceId"],
    where: { ...baseWhere, ...createdAtFilter },
    _count: { id: true },
    _sum: { valueCents: true },
  })
  
  const sourceIds = grouped.map((g) => g.leadSourceId).filter((id): id is string => !!id)
  const sources = sourceIds.length 
    ? await prisma.leadSource.findMany({ where: { id: { in: sourceIds } }, select: { id: true, name: true } }) 
    : []
  const sourceMap = new Map(sources.map((s) => [s.id, s.name]))
  
  return grouped.map((g) => ({
    id: g.leadSourceId || "unknown",
    name: g.leadSourceId ? sourceMap.get(g.leadSourceId) || "Unknown" : "No Source",
    dealCount: g._count.id,
    totalValueCents: g._sum.valueCents || 0,
  }))
}

async function fetchBranchStats(
  workspaceId: string,
  baseWhere: Prisma.DealWhereInput,
  createdAtFilter: Prisma.DealWhereInput,
  closedAtFilter: Prisma.DealWhereInput
) {
  const allBranches = await prisma.branch.findMany({
    where: { workspaceId },
    select: { id: true, name: true },
  })
  
  const [branchStats, wonByBranch] = await Promise.all([
    prisma.deal.groupBy({
      by: ["branchId"],
      where: { ...baseWhere, ...createdAtFilter },
      _count: { id: true },
      _sum: { valueCents: true },
    }),
    prisma.deal.groupBy({
      by: ["branchId"],
      where: { ...baseWhere, ...closedAtFilter, status: "won" },
      _sum: { valueCents: true },
    }),
  ])
  
  const branchMap = new Map(branchStats.map((b) => [b.branchId, b]))
  const wonMap = new Map(wonByBranch.map((b) => [b.branchId, b._sum.valueCents || 0]))
  
  return {
    allBranches,
    branches: allBranches.map((branch) => {
      const stats = branchMap.get(branch.id)
      return {
        id: branch.id,
        name: branch.name,
        dealCount: stats?._count.id || 0,
        totalValueCents: stats?._sum.valueCents || 0,
        wonValueCents: wonMap.get(branch.id) || 0,
      }
    }),
  }
}

async function fetchPipelineStats(
  workspaceId: string,
  pipelineIdFilter: string | undefined,
  baseWhere: Prisma.DealWhereInput,
  createdAtFilter: Prisma.DealWhereInput
): Promise<{ pipelineStats: PipelineStats[]; allPipelines: { id: string; name: string }[] }> {
  const pipelinesWhere: { workspaceId: string; id?: string } = { workspaceId }
  if (pipelineIdFilter) pipelinesWhere.id = pipelineIdFilter

  const [pipelines, dealsGrouped] = await Promise.all([
    prisma.pipeline.findMany({
      where: pipelinesWhere,
      include: { stages: { orderBy: { order: "asc" } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.deal.groupBy({
      by: ["pipelineId", "stageId"],
      where: { ...baseWhere, ...createdAtFilter },
      _count: { id: true },
      _sum: { valueCents: true },
    }),
  ])

  const pipelineIds = pipelines.map((p) => p.id)
  const dealsByStage = new Map<string, { count: number; totalValueCents: number }>()
  
  for (const row of dealsGrouped) {
    if (pipelineIds.includes(row.pipelineId)) {
      dealsByStage.set(row.stageId, {
        count: row._count.id,
        totalValueCents: Number(row._sum.valueCents ?? 0),
      })
    }
  }

  const allPipelines = pipelines.map((p) => ({ id: p.id, name: p.name }))
  const pipelineStats: PipelineStats[] = pipelines.map((pipeline) => {
    const stages: StageStats[] = pipeline.stages.map((stage) => {
      const s = dealsByStage.get(stage.id) || { count: 0, totalValueCents: 0 }
      return {
        stageId: stage.id,
        stageName: stage.name,
        stageColor: stage.color,
        stageOrder: stage.order,
        count: s.count,
        totalValueCents: s.totalValueCents,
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

async function fetchAggregatedDealStats(
  baseWhere: Prisma.DealWhereInput,
  createdAtFilter: Prisma.DealWhereInput,
  closedAtFilter: Prisma.DealWhereInput,
  prevClosedAtFilter: Prisma.DealWhereInput,
  prevCreatedAtFilter: Prisma.DealWhereInput
) {
  const [wonAgg, prevWonAgg, lostCount, totalOpenAgg, prevOpenAgg, unsortedCount] = await Promise.all([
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
    prisma.deal.count({ where: { ...baseWhere, ...createdAtFilter, isUnsorted: true } }),
  ])

  const wonCount = wonAgg._count.id || 0
  const winRate = wonCount + lostCount > 0 ? (wonCount / (wonCount + lostCount)) * 100 : 0
  const wonValueTrend = calcTrend(wonAgg._sum.valueCents || 0, prevWonAgg._sum.valueCents || 0)
  const totalOpenCountTrend = calcTrend(totalOpenAgg._count.id || 0, prevOpenAgg._count.id || 0)

  return {
    wonAgg,
    lostCount,
    totalOpenAgg,
    unsortedCount,
    winRate,
    wonValueTrend,
    totalOpenCountTrend,
  }
}

async function fetchErrorStats(workspaceId: string, twentyFourHoursAgo: Date) {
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
  end: Date
) {
  const activities = await prisma.auditLog.findMany({
    where: {
      workspaceId,
      ...(period !== "all" ? { createdAt: { gte: start, lte: end } } : {}),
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

function calculateAvgDealDuration(closedDeals: { createdAt: Date; closedAt: Date | null }[]): number {
  const totalDurationMs = closedDeals.reduce((sum, d) => {
    if (!d.closedAt) return sum
    return sum + (d.closedAt.getTime() - d.createdAt.getTime())
  }, 0)
  return closedDeals.length > 0 ? totalDurationMs / closedDeals.length / MS_PER_DAY : 0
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

export async function fetchDashboardStatsOptimized(filters: DashboardFilters): Promise<DashboardStatsResponse> {
  const dateFilters = buildDateFilters(filters)
  const { createdAtFilter, closedAtFilter, prevClosedAtFilter, prevCreatedAtFilter, start, end } = dateFilters

  const baseWhere = buildBaseWhere(
    filters.workspaceId,
    filters.branchIdFilter,
    filters.canViewAllDeals,
    filters.userId
  )

  const now = new Date()
  const twentyFourHoursAgo = new Date(Date.now() - HOURS_24_IN_MS)
  const startOfToday = new Date(now.getTime() - filters.tzOffsetMinutes * MS_PER_MINUTE)
  startOfToday.setHours(0, 0, 0, 0)

  const [
    { pipelineStats, allPipelines },
    tasks,
    managers,
    leadSources,
    branchData,
    priorityStats,
    errorStats,
    recentActivities,
    topDeals,
    closedDeals,
    dealStats,
  ] = await Promise.all([
    fetchPipelineStats(filters.workspaceId, filters.pipelineIdFilter, baseWhere, createdAtFilter),
    fetchTaskStatsOptimized(filters.workspaceId, filters.tzOffsetMinutes),
    fetchManagerStats(baseWhere, createdAtFilter),
    fetchLeadSourceStats(baseWhere, createdAtFilter),
    fetchBranchStats(filters.workspaceId, baseWhere, createdAtFilter, closedAtFilter),
    prisma.deal.groupBy({
      by: ["priority"],
      where: { ...baseWhere, ...createdAtFilter, status: "open" },
      _count: { id: true },
    }),
    fetchErrorStats(filters.workspaceId, twentyFourHoursAgo),
    fetchRecentActivities(filters.workspaceId, filters.period, start, end),
    fetchTopDeals(baseWhere, createdAtFilter),
    prisma.deal.findMany({
      where: { ...baseWhere, ...closedAtFilter, status: { in: ["won", "lost"] }, closedAt: { not: null } },
      select: { createdAt: true, closedAt: true },
    }),
    fetchAggregatedDealStats(baseWhere, createdAtFilter, closedAtFilter, prevClosedAtFilter, prevCreatedAtFilter),
  ])

  const avgDealDurationDays = calculateAvgDealDuration(closedDeals)
  const forecast = generateForecast(filters.period, startOfToday, end)
  const targetStats = await fetchTargetStats(
    filters.workspaceId, 
    filters.period, 
    start, 
    end, 
    now, 
    dealStats.wonAgg._sum.valueCents || 0
  )

  return {
    pipelines: pipelineStats,
    allPipelines,
    allBranches: branchData.allBranches,
    tasks,
    managers,
    leadSources,
    forecast,
    branches: branchData.branches,
    priorityStats: priorityStats.map((p) => ({ priority: p.priority, count: p._count.id })),
    errorStats,
    wonValueCents: dealStats.wonAgg._sum.valueCents || 0,
    wonValueTrend: dealStats.wonValueTrend,
    totalOpenValueCents: dealStats.totalOpenAgg._sum.valueCents || 0,
    totalOpenCount: dealStats.totalOpenAgg._count.id || 0,
    totalOpenCountTrend: dealStats.totalOpenCountTrend,
    winRate: dealStats.winRate,
    unsortedCount: dealStats.unsortedCount,
    avgDealDurationDays,
    targetStats,
    topDeals,
    recentActivities,
  }
}
