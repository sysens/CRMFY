import { prisma } from "@/lib/server/db"
import { Prisma } from "@prisma/client"
import { logger } from "@/lib/server/logger"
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
import { buildClosedStageWhere, buildLostStageWhere, buildWonStageWhere } from "../deal/stage-status"

const LEAD_STAGE_PIPELINE_NAME = "__crmfy_lead_pipeline__"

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

  const startOfTomorrow = new Date(startOfToday.getTime() + MS_PER_DAY)
  const startOfDayAfterTomorrow = new Date(startOfTomorrow.getTime() + MS_PER_DAY)

  const taskBaseWhere: Prisma.TaskWhereInput = {
    workspaceId: filters.workspaceId,
    deletedAt: null,
    isDone: false,
  }
  if (filters.branchIdFilter) {
    taskBaseWhere.deal = { branchId: filters.branchIdFilter }
  }
  if (!filters.canViewAllDeals) {
    taskBaseWhere.OR = [
      { ownerId: filters.userId },
      { assignees: { some: { id: filters.userId } } },
    ]
  }

  const [overdueCount, todayCount, tomorrowCount, totalPendingCount] = await Promise.all([
    prisma.task.count({
      where: { ...taskBaseWhere, dueAt: { lt: startOfToday } },
    }),
    prisma.task.count({
      where: { ...taskBaseWhere, dueAt: { gte: startOfToday, lt: startOfTomorrow } },
    }),
    prisma.task.count({
      where: { ...taskBaseWhere, dueAt: { gte: startOfTomorrow, lt: startOfDayAfterTomorrow } },
    }),
    prisma.task.count({ where: taskBaseWhere }),
  ])

  return {
    overdueCount,
    todayCount,
    tomorrowCount,
    totalPendingCount,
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
  const managers = new Map<string | null, { count: number; valueCents: bigint }>()
  const leadSources = new Map<string | null, { count: number; valueCents: bigint }>()
  const branches = new Map<string | null, { count: number; valueCents: bigint }>()
  const priorities = new Map<string, number>()
  const stages = new Map<string, { count: number; valueCents: bigint; pipelineId: string }>()

  const openDealsWhere: Prisma.DealWhereInput = {
    ...baseWhere,
    ...createdAtFilter,
    NOT: {
      OR: [
        { status: { in: ["won", "lost"] } },
        { stage: buildClosedStageWhere() },
      ],
    },
  }
  const allDealsWhere: Prisma.DealWhereInput = { ...baseWhere, ...createdAtFilter }

  const [managerRows, sourceRows, branchRows, priorityRows, stageRows] = await Promise.all([
    prisma.deal.groupBy({
      by: ["ownerId"],
      where: openDealsWhere,
      _count: { _all: true },
      _sum: { valueCents: true },
    }),
    prisma.deal.groupBy({
      by: ["leadSourceId"],
      where: openDealsWhere,
      _count: { _all: true },
      _sum: { valueCents: true },
    }),
    prisma.deal.groupBy({
      by: ["branchId"],
      where: openDealsWhere,
      _count: { _all: true },
      _sum: { valueCents: true },
    }),
    prisma.deal.groupBy({
      by: ["priority"],
      where: openDealsWhere,
      _count: { _all: true },
    }),
    prisma.deal.groupBy({
      by: ["stageId", "pipelineId"],
      where: allDealsWhere,
      _count: { _all: true },
      _sum: { valueCents: true },
    }),
  ])

  for (const row of managerRows) {
    managers.set(row.ownerId, {
      count: row._count._all,
      valueCents: BigInt(row._sum.valueCents || 0),
    })
  }

  for (const row of sourceRows) {
    leadSources.set(row.leadSourceId, {
      count: row._count._all,
      valueCents: BigInt(row._sum.valueCents || 0),
    })
  }

  for (const row of branchRows) {
    branches.set(row.branchId, {
      count: row._count._all,
      valueCents: BigInt(row._sum.valueCents || 0),
    })
  }

  for (const row of priorityRows) {
    const priorityKey = row.priority || "none"
    priorities.set(priorityKey, row._count._all)
  }

  for (const row of stageRows) {
    stages.set(row.stageId, {
      count: row._count._all,
      valueCents: BigInt(row._sum.valueCents || 0),
      pipelineId: row.pipelineId,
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
  const pipelinesWhere: {
    workspaceId: string
    deletedAt: null
    name: { not: string }
    id?: string
  } = {
    workspaceId,
    deletedAt: null,
    name: { not: LEAD_STAGE_PIPELINE_NAME },
  }
  if (pipelineIdFilter) pipelinesWhere.id = pipelineIdFilter

  const visiblePipelineIds = Array.from(
    new Set(Array.from(groupedStats.stages.values()).map((value) => value.pipelineId))
  ).filter((id): id is string => Boolean(id))

  const [pipelines, allPipelinesList] = await Promise.all([
    prisma.pipeline.findMany({
      where: pipelinesWhere,
      include: {
        stages: {
          where: { deletedAt: null },
          orderBy: { order: "asc" },
        },
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.pipeline.findMany({
      where: {
        workspaceId,
        deletedAt: null,
        name: { not: LEAD_STAGE_PIPELINE_NAME },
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
}

async function fetchDealAggregates(
  baseWhere: Prisma.DealWhereInput,
  createdAtFilter: Prisma.DealWhereInput,
  closedAtFilter: Prisma.DealWhereInput
): Promise<DealAggregates> {
  const wonDealsWhere: Prisma.DealWhereInput = {
    ...baseWhere,
    ...closedAtFilter,
    OR: [
      { status: "won" },
      { stage: buildWonStageWhere() },
    ],
  }
  const lostDealsWhere: Prisma.DealWhereInput = {
    ...baseWhere,
    ...closedAtFilter,
    OR: [
      { status: "lost" },
      { stage: buildLostStageWhere() },
    ],
  }
  const openDealsWhere: Prisma.DealWhereInput = {
    ...baseWhere,
    ...createdAtFilter,
    NOT: {
      OR: [
        { status: { in: ["won", "lost"] } },
        { stage: buildClosedStageWhere() },
      ],
    },
  }

  const [wonAggregate, wonByBranchRows, lostCount, openAggregate] = await Promise.all([
    prisma.deal.aggregate({
      where: wonDealsWhere,
      _count: { id: true },
      _sum: { valueCents: true },
    }),
    prisma.deal.groupBy({
      by: ["branchId"],
      where: wonDealsWhere,
      _sum: { valueCents: true },
    }),
    prisma.deal.count({ where: lostDealsWhere }),
    prisma.deal.aggregate({
      where: openDealsWhere,
      _count: { id: true },
      _sum: { valueCents: true },
    }),
  ])

  const wonByBranch = new Map<string | null, bigint>()
  const wonValueCents = BigInt(wonAggregate._sum.valueCents || 0)

  for (const row of wonByBranchRows) {
    wonByBranch.set(row.branchId, BigInt(row._sum.valueCents || 0))
  }

  const openValueCents = BigInt(openAggregate._sum.valueCents || 0)

  return {
    wonCount: wonAggregate._count.id || 0,
    wonValueCents,
    lostCount,
    openCount: openAggregate._count.id || 0,
    openValueCents,
    wonByBranch,
  }
}

async function fetchWonAvgDealDurationDays(
  filters: DashboardFilters,
  start: Date,
  end: Date
): Promise<number> {
  const conditions: Prisma.Sql[] = [
    Prisma.sql`d."workspaceId" = ${filters.workspaceId}`,
    Prisma.sql`d."deletedAt" IS NULL`,
    Prisma.sql`d."closedAt" IS NOT NULL`,
  ]

  if (filters.branchIdFilter) {
    conditions.push(Prisma.sql`d."branchId" = ${filters.branchIdFilter}`)
  }

  if (filters.pipelineIdFilter) {
    conditions.push(Prisma.sql`d."pipelineId" = ${filters.pipelineIdFilter}`)
  }

  if (!filters.canViewAllDeals) {
    conditions.push(Prisma.sql`d."ownerId" = ${filters.userId}`)
  }

  if (filters.period !== "all") {
    conditions.push(Prisma.sql`d."closedAt" >= ${start}`)
    conditions.push(Prisma.sql`d."closedAt" <= ${end}`)
  }

  const whereSql = Prisma.join(conditions, " AND ")
  const wonNamePartsSql = Prisma.join([
    Prisma.sql`s."name" ILIKE '%won%'`,
    Prisma.sql`s."name" ILIKE '%closed won%'`,
    Prisma.sql`s."name" ILIKE '%muvaffaq%'`,
    Prisma.sql`s."name" ILIKE '%yopildi (muvaffaq%'`,
    Prisma.sql`s."name" ILIKE '%yutildi%'`,
  ], " OR ")

  const rows = await prisma.$queryRaw<Array<{ avgDays: number | string | null }>>(Prisma.sql`
    SELECT AVG(EXTRACT(EPOCH FROM (d."closedAt" - d."createdAt")) / 86400.0)::float8 AS "avgDays"
    FROM "Deal" d
    LEFT JOIN "Stage" s ON s."id" = d."stageId"
    WHERE ${whereSql}
      AND (
        d."status" = 'won'
        OR s."stageType" = 'won'::"StageType"
        OR (${wonNamePartsSql})
      )
  `)

  const avgDaysRaw = rows[0]?.avgDays
  const avgDays = typeof avgDaysRaw === "string" ? Number(avgDaysRaw) : avgDaysRaw
  return typeof avgDays === "number" && Number.isFinite(avgDays) ? avgDays : 0
}

async function fetchPrevPeriodStats(
  baseWhere: Prisma.DealWhereInput,
  prevClosedAtFilter: Prisma.DealWhereInput,
  prevCreatedAtFilter: Prisma.DealWhereInput
) {
  const [prevWonAgg, prevOpenCount] = await Promise.all([
    prisma.deal.aggregate({
      where: {
        ...baseWhere,
        ...prevClosedAtFilter,
        OR: [
          { status: "won" },
          { stage: buildWonStageWhere() },
        ],
      },
      _count: { id: true },
      _sum: { valueCents: true },
    }),
    prisma.deal.count({
      where: {
        ...baseWhere,
        ...prevCreatedAtFilter,
        NOT: {
          OR: [
            { status: { in: ["won", "lost"] } },
            { stage: buildClosedStageWhere() },
          ],
        },
      },
    }),
  ])

  return {
    prevWonCount: prevWonAgg._count.id || 0,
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
  const startedAt = Date.now()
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
    avgDealDurationDays,
    prevPeriodStats,
    tasks,
    errorStats,
    recentActivities,
    topDeals,
  ] = await Promise.all([
    fetchDealGroupStats(baseWhere, createdAtFilter),
    fetchDealAggregates(baseWhere, createdAtFilter, closedAtFilter),
    fetchWonAvgDealDurationDays(filters, start, end),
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
  const afterPrimaryQueriesAt = Date.now()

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
  const afterSecondaryQueriesAt = Date.now()

  const wonValueCents = Number(dealAggregates.wonValueCents)
  const wonCountTrend = calcTrend(dealAggregates.wonCount, prevPeriodStats.prevWonCount)
  const winRate = dealAggregates.wonCount + dealAggregates.lostCount > 0 
    ? (dealAggregates.wonCount / (dealAggregates.wonCount + dealAggregates.lostCount)) * 100 
    : 0
  const wonValueTrend = calcTrend(wonValueCents, prevPeriodStats.prevWonValueCents)
  const totalOpenCountTrend = calcTrend(dealAggregates.openCount, prevPeriodStats.prevOpenCount)

  const forecastBase = filters.period === "all" || filters.period === "thisYear" ? new Date(startOfToday) : new Date(end)
  const [forecast, targetStats] = await Promise.all([
    fillForecastValues(
      generateForecast(filters.period, startOfToday, end),
      filters,
      baseWhere,
      forecastBase
    ),
    fetchTargetStats(
      filters.workspaceId,
      filters.period,
      start,
      end,
      now,
      wonValueCents
    ),
  ])
  const afterForecastAndTargetAt = Date.now()

  const priorityStats = Array.from(groupedStats.priorities.entries()).map(([priority, count]) => ({
    priority,
    count,
  }))

  const response: DashboardStatsResponse = {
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
    wonCount: dealAggregates.wonCount,
    wonCountTrend,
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

  const totalMs = Date.now() - startedAt
  if (totalMs > 1200) {
    logger.warn(
      {
        workspaceId: filters.workspaceId,
        period: filters.period,
        pipelineIdFilter: filters.pipelineIdFilter,
        branchIdFilter: filters.branchIdFilter,
        totalMs,
        primaryQueriesMs: afterPrimaryQueriesAt - startedAt,
        secondaryQueriesMs: afterSecondaryQueriesAt - afterPrimaryQueriesAt,
        forecastAndTargetMs: afterForecastAndTargetAt - afterSecondaryQueriesAt,
      },
      "[dashboard] slow stats request"
    )
  }

  return response
}
