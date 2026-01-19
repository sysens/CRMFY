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
  ManagerStats,
  SourceStats,
  BranchStats,
  PriorityStats,
  ErrorStats,
  TopDeal,
  RecentActivity,
  TargetStats,
  ForecastPoint,
} from "./types"

interface OptimizedCoreStats {
  wonValueCents: number
  prevWonValueCents: number
  lostCount: number
  totalOpenValueCents: number
  totalOpenCount: number
  prevOpenCount: number
  unsortedCount: number
}

async function fetchCoreStatsOptimized(
  filters: DashboardFilters,
  baseWhere: Prisma.DealWhereInput,
  createdAtFilter: Prisma.DealWhereInput,
  closedAtFilter: Prisma.DealWhereInput,
  prevClosedAtFilter: Prisma.DealWhereInput,
  prevCreatedAtFilter: Prisma.DealWhereInput
): Promise<OptimizedCoreStats> {
  const result = await prisma.$queryRaw<Array<{
    won_value: bigint | null
    prev_won_value: bigint | null
    lost_count: bigint
    open_value: bigint | null
    open_count: bigint
    prev_open_count: bigint
    unsorted_count: bigint
  }>>`
    SELECT
      COALESCE(SUM(CASE WHEN status = 'won' AND "closedAt" >= ${closedAtFilter.closedAt ? (closedAtFilter.closedAt as { gte: Date }).gte : new Date(0)} 
        AND "closedAt" <= ${closedAtFilter.closedAt ? (closedAtFilter.closedAt as { lte: Date }).lte : new Date()} 
        THEN "valueCents" ELSE 0 END), 0) as won_value,
      COALESCE(SUM(CASE WHEN status = 'won' AND "closedAt" >= ${prevClosedAtFilter.closedAt ? (prevClosedAtFilter.closedAt as { gte: Date }).gte : new Date(0)} 
        AND "closedAt" < ${prevClosedAtFilter.closedAt ? (prevClosedAtFilter.closedAt as { lte: Date }).lte : new Date(0)} 
        THEN "valueCents" ELSE 0 END), 0) as prev_won_value,
      COUNT(CASE WHEN status = 'lost' AND "closedAt" >= ${closedAtFilter.closedAt ? (closedAtFilter.closedAt as { gte: Date }).gte : new Date(0)} 
        AND "closedAt" <= ${closedAtFilter.closedAt ? (closedAtFilter.closedAt as { lte: Date }).lte : new Date()} 
        THEN 1 END) as lost_count,
      COALESCE(SUM(CASE WHEN status = 'open' AND "createdAt" >= ${createdAtFilter.createdAt ? (createdAtFilter.createdAt as { gte: Date }).gte : new Date(0)} 
        AND "createdAt" <= ${createdAtFilter.createdAt ? (createdAtFilter.createdAt as { lte: Date }).lte : new Date()} 
        THEN "valueCents" ELSE 0 END), 0) as open_value,
      COUNT(CASE WHEN status = 'open' AND "createdAt" >= ${createdAtFilter.createdAt ? (createdAtFilter.createdAt as { gte: Date }).gte : new Date(0)} 
        AND "createdAt" <= ${createdAtFilter.createdAt ? (createdAtFilter.createdAt as { lte: Date }).lte : new Date()} 
        THEN 1 END) as open_count,
      COUNT(CASE WHEN status = 'open' AND "createdAt" >= ${prevCreatedAtFilter.createdAt ? (prevCreatedAtFilter.createdAt as { gte: Date }).gte : new Date(0)} 
        AND "createdAt" < ${prevCreatedAtFilter.createdAt ? (prevCreatedAtFilter.createdAt as { lte: Date }).lte : new Date(0)} 
        THEN 1 END) as prev_open_count,
      COUNT(CASE WHEN "isUnsorted" = true AND "createdAt" >= ${createdAtFilter.createdAt ? (createdAtFilter.createdAt as { gte: Date }).gte : new Date(0)} 
        AND "createdAt" <= ${createdAtFilter.createdAt ? (createdAtFilter.createdAt as { lte: Date }).lte : new Date()} 
        THEN 1 END) as unsorted_count
    FROM "Deal"
    WHERE "workspaceId" = ${filters.workspaceId}
      AND "deletedAt" IS NULL
      ${filters.branchIdFilter ? Prisma.sql`AND "branchId" = ${filters.branchIdFilter}` : Prisma.empty}
      ${!filters.canViewAllDeals ? Prisma.sql`AND "ownerId" = ${filters.userId}` : Prisma.empty}
  `

  const row = result[0] || {
    won_value: BigInt(0),
    prev_won_value: BigInt(0),
    lost_count: BigInt(0),
    open_value: BigInt(0),
    open_count: BigInt(0),
    prev_open_count: BigInt(0),
    unsorted_count: BigInt(0),
  }

  return {
    wonValueCents: Number(row.won_value),
    prevWonValueCents: Number(row.prev_won_value),
    lostCount: Number(row.lost_count),
    totalOpenValueCents: Number(row.open_value),
    totalOpenCount: Number(row.open_count),
    prevOpenCount: Number(row.prev_open_count),
    unsortedCount: Number(row.unsorted_count),
  }
}

async function fetchTaskStatsOptimized(workspaceId: string, tzOffsetMinutes: number): Promise<TaskStats> {
  const now = new Date()
  const startOfToday = new Date(now.getTime() - tzOffsetMinutes * 60_000)
  startOfToday.setUTCHours(0, 0, 0, 0)
  startOfToday.setTime(startOfToday.getTime() + tzOffsetMinutes * 60_000)
  
  const endOfToday = new Date(startOfToday)
  endOfToday.setUTCHours(23, 59, 59, 999)
  
  const startOfTomorrow = new Date(startOfToday.getTime() + 24 * 60 * 60 * 1000)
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

export async function fetchDashboardStatsOptimized(filters: DashboardFilters): Promise<DashboardStatsResponse> {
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
    filters.userId
  )

  const now = new Date()
  const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000)
  const startOfToday = new Date(now.getTime() - filters.tzOffsetMinutes * 60_000)
  startOfToday.setHours(0, 0, 0, 0)

  const pipelinesWhere: { workspaceId: string; id?: string } = { workspaceId: filters.workspaceId }
  if (filters.pipelineIdFilter) pipelinesWhere.id = filters.pipelineIdFilter

  const [
    pipelines,
    dealsGrouped,
    tasks,
    managers,
    leadSources,
    branches,
    priorityStats,
    errorCount,
    recentErrors,
    recentActivities,
    topDeals,
    closedDeals,
    target,
  ] = await Promise.all([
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
    fetchTaskStatsOptimized(filters.workspaceId, filters.tzOffsetMinutes),
    prisma.deal.groupBy({
      by: ["ownerId"],
      where: { ...baseWhere, ...createdAtFilter },
      _count: { id: true },
      _sum: { valueCents: true },
    }).then(async (grouped) => {
      const ownerIds = grouped.map((g) => g.ownerId).filter((id): id is string => !!id)
      const users = ownerIds.length ? await prisma.user.findMany({ where: { id: { in: ownerIds } }, select: { id: true, name: true } }) : []
      const userMap = new Map(users.map((u) => [u.id, u.name]))
      return grouped.map((g) => ({
        id: g.ownerId || "unassigned",
        name: g.ownerId ? userMap.get(g.ownerId) || "Unknown" : "Unassigned",
        dealCount: g._count.id,
        totalValueCents: g._sum.valueCents || 0,
      }))
    }),
    prisma.deal.groupBy({
      by: ["leadSourceId"],
      where: { ...baseWhere, ...createdAtFilter },
      _count: { id: true },
      _sum: { valueCents: true },
    }).then(async (grouped) => {
      const sourceIds = grouped.map((g) => g.leadSourceId).filter((id): id is string => !!id)
      const sources = sourceIds.length ? await prisma.leadSource.findMany({ where: { id: { in: sourceIds } }, select: { id: true, name: true } }) : []
      const sourceMap = new Map(sources.map((s) => [s.id, s.name]))
      return grouped.map((g) => ({
        id: g.leadSourceId || "unknown",
        name: g.leadSourceId ? sourceMap.get(g.leadSourceId) || "Unknown" : "No Source",
        dealCount: g._count.id,
        totalValueCents: g._sum.valueCents || 0,
      }))
    }),
    prisma.branch.findMany({
      where: { workspaceId: filters.workspaceId },
      select: { id: true, name: true },
    }).then(async (allBranches) => {
      const branchStats = await prisma.deal.groupBy({
        by: ["branchId"],
        where: { ...baseWhere, ...createdAtFilter },
        _count: { id: true },
        _sum: { valueCents: true },
      })
      const wonByBranch = await prisma.deal.groupBy({
        by: ["branchId"],
        where: { ...baseWhere, ...closedAtFilter, status: "won" },
        _sum: { valueCents: true },
      })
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
    }),
    prisma.deal.groupBy({
      by: ["priority"],
      where: { ...baseWhere, ...createdAtFilter, status: "open" },
      _count: { id: true },
    }),
    prisma.webhookLog.count({
      where: { workspaceId: filters.workspaceId, status: "error", createdAt: { gte: twentyFourHoursAgo } },
    }),
    prisma.webhookLog.findMany({
      where: { workspaceId: filters.workspaceId, status: "error" },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, message: true, provider: true, createdAt: true },
    }),
    prisma.auditLog.findMany({
      where: {
        workspaceId: filters.workspaceId,
        ...(filters.period !== "all" ? { createdAt: { gte: start, lte: end } } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 10,
      include: { user: { select: { name: true } } },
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

  const wonAgg = await prisma.deal.aggregate({
    where: { ...baseWhere, ...closedAtFilter, status: "won" },
    _sum: { valueCents: true },
    _count: { id: true },
  })
  const prevWonAgg = await prisma.deal.aggregate({
    where: { ...baseWhere, ...prevClosedAtFilter, status: "won" },
    _sum: { valueCents: true },
  })
  const lostCount = await prisma.deal.count({ where: { ...baseWhere, ...closedAtFilter, status: "lost" } })
  const totalOpenAgg = await prisma.deal.aggregate({
    where: { ...baseWhere, ...createdAtFilter, status: "open" },
    _sum: { valueCents: true },
    _count: { id: true },
  })
  const prevOpenAgg = await prisma.deal.aggregate({
    where: { ...baseWhere, ...prevCreatedAtFilter, status: "open" },
    _count: { id: true },
  })
  const unsortedCount = await prisma.deal.count({ where: { ...baseWhere, ...createdAtFilter, isUnsorted: true } })

  const totalDurationMs = closedDeals.reduce((sum, d) => {
    if (!d.closedAt) return sum
    return sum + (d.closedAt.getTime() - d.createdAt.getTime())
  }, 0)
  const avgDealDurationDays = closedDeals.length > 0 ? totalDurationMs / closedDeals.length / (1000 * 60 * 60 * 24) : 0

  const wonCount = wonAgg._count.id || 0
  const winRate = wonCount + lostCount > 0 ? (wonCount / (wonCount + lostCount)) * 100 : 0
  const wonValueTrend = calcTrend(wonAgg._sum.valueCents || 0, prevWonAgg._sum.valueCents || 0)
  const totalOpenCountTrend = calcTrend(totalOpenAgg._count.id || 0, prevOpenAgg._count.id || 0)

  const targetStats: TargetStats | null = target
    ? {
        targetCents: target.targetCents,
        actualCents: wonAgg._sum.valueCents || 0,
        fulfillment: target.targetCents > 0 ? ((wonAgg._sum.valueCents || 0) / target.targetCents) * 100 : 0,
        period: target.period,
      }
    : null

  const forecast: ForecastPoint[] = []
  const forecastBase = filters.period === "all" || filters.period === "thisYear" ? new Date(startOfToday) : new Date(end)
  for (let i = 6; i >= 0; i--) {
    const d = new Date(forecastBase)
    d.setDate(d.getDate() - i)
    forecast.push({ name: d.toLocaleDateString("en-US", { weekday: "short" }), value: 0 })
  }

  return {
    pipelines: pipelineStats,
    allPipelines,
    allBranches: branches.allBranches,
    tasks,
    managers,
    leadSources,
    forecast,
    branches: branches.branches,
    priorityStats: priorityStats.map((p) => ({ priority: p.priority, count: p._count.id })),
    errorStats: {
      count: errorCount,
      recentErrors: recentErrors.map((e) => ({
        id: e.id,
        message: e.message || "Unknown error",
        provider: e.provider,
        createdAt: e.createdAt,
      })),
    },
    wonValueCents: wonAgg._sum.valueCents || 0,
    wonValueTrend,
    totalOpenValueCents: totalOpenAgg._sum.valueCents || 0,
    totalOpenCount: totalOpenAgg._count.id || 0,
    totalOpenCountTrend,
    winRate,
    unsortedCount,
    avgDealDurationDays,
    targetStats,
    topDeals: topDeals.map((d) => ({
      id: d.id,
      name: d.title,
      valueCents: d.valueCents,
      contactName: d.contact?.name || "No Contact",
      stageName: d.stage?.name || "No Stage",
    })),
    recentActivities: recentActivities.map((a) => ({
      id: a.id,
      action: a.action,
      entityType: a.entityType || "unknown",
      entityId: a.entityId || "unknown",
      details: a.payload,
      createdAt: a.createdAt,
      user: { name: a.user?.name || "System" },
    })),
  }
}
