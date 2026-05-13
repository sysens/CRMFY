import { prisma } from "@/lib/server/db"
import { logger } from "@/lib/server/logger"
import { type RedactableJsonValue } from "@/lib/shared/redaction"
import {
  DashboardFilters,
  DashboardStatsResponse,
  type DealWhereClause,
  type TaskWhereClause,
  getPeriodBoundaries,
  buildBaseWhere,
  calcTrend,
  PipelineStats,
  StageStats,
  TaskCalendarStats,
  TaskStats,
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
import { fetchTargetStats } from "./target-stats"
import { fetchEmployeePresenceHeatmap } from "./presence-heatmap"
import {
  buildDashboardSpanAttributes,
  recordDashboardLatencyMeasurements,
  runDashboardSpan,
} from "./sentry-instrumentation"

const INTERNAL_PIPELINE_NAME_PREFIX = "__crmfy_"
const DASHBOARD_STATS_NOTICE_MS = 1000

function readPositiveMsEnv(name: string, fallbackMs: number): number {
  const parsed = Number(process.env[name])
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallbackMs
}

const DASHBOARD_STATS_WARN_MS = readPositiveMsEnv("DASHBOARD_STATS_WARN_MS", 1500)

interface DateFilters {
  createdAtFilter: DealWhereClause
  closedAtFilter: DealWhereClause
  prevClosedAtFilter: DealWhereClause
  prevCreatedAtFilter: DealWhereClause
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

  const taskBaseWhere = buildTaskBaseWhere(filters, { onlyOpen: true })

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

function buildTaskBaseWhere(
  filters: DashboardFilters,
  options: { onlyOpen: boolean }
): TaskWhereClause {
  const taskBaseWhere: TaskWhereClause = {
    workspaceId: filters.workspaceId,
    deletedAt: null,
  }
  const andFilters: TaskWhereClause[] = []

  if (options.onlyOpen) {
    taskBaseWhere.isDone = false
  }

  if (filters.branchIdFilter) {
    andFilters.push({
      OR: [
        { branchId: filters.branchIdFilter },
        { deal: { branchId: filters.branchIdFilter } },
      ],
    })
  }

  if (!filters.canViewAllDeals) {
    andFilters.push({
      OR: [
        { ownerId: filters.userId },
        { assignees: { some: { id: filters.userId } } },
      ],
    })
  }

  if (andFilters.length > 0) {
    taskBaseWhere.AND = andFilters
  }

  return taskBaseWhere
}

async function fetchTaskCalendarStats(
  filters: DashboardFilters,
  now: Date
): Promise<TaskCalendarStats> {
  const safeTzOffsetMinutes = Number.isFinite(filters.tzOffsetMinutes) ? filters.tzOffsetMinutes : 0
  const localNow = new Date(now.getTime() - safeTzOffsetMinutes * MS_PER_MINUTE)
  const year = localNow.getUTCFullYear()
  const monthIndex = localNow.getUTCMonth()
  const yearStart = new Date(Date.UTC(year, 0, 1) + safeTzOffsetMinutes * MS_PER_MINUTE)
  const nextYearStart = new Date(Date.UTC(year + 1, 0, 1) + safeTzOffsetMinutes * MS_PER_MINUTE)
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
    take: 500,
    where: {
      ...taskBaseWhere,
      dueAt: { gte: yearStart, lt: nextYearStart },
    },
  })

  return {
    year,
    monthIndex,
    tasks: tasks.map((task) => ({
      createdAt: task.createdAt.toISOString(),
      dueAt: task.dueAt.toISOString(),
      id: task.id,
      isDone: task.isDone,
      title: task.title?.trim() || "Nomsiz vazifa",
    })),
  }
}

interface DealGroupStats {
  managers: Map<string | null, { count: number; valueCents: bigint }>
  leadSources: Map<string | null, { count: number; valueCents: bigint }>
  branches: Map<string | null, { count: number; valueCents: bigint }>
  priorities: Map<string, number>
  stages: Map<string, { count: number; valueCents: bigint; pipelineId: string }>
}

interface DashboardWorkspaceMemberRow {
  userId: string
  user: {
    id: string
    name: string | null
  }
}

interface DashboardLeadSourceRow {
  id: string
  name: string
}

interface DashboardBranchRow {
  id: string
  name: string
}

interface DashboardPipelineStageRow {
  id: string
  name: string
  color: string
  order: number
}

interface DashboardPipelineRow {
  id: string
  name: string
  stages: DashboardPipelineStageRow[]
}

interface DashboardPipelineListRow {
  id: string
  name: string
}

interface DashboardWebhookErrorRow {
  id: string
  message: string | null
  provider: string
  createdAt: Date
}

interface DashboardActivityRow {
  id: string
  action: string
  entityType: string | null
  entityId: string | null
  payload: RedactableJsonValue | null
  createdAt: Date
  user: {
    name: string | null
  } | null
}

interface DashboardTopDealRow {
  id: string
  title: string
  valueCents: number
  contact: {
    name: string | null
  } | null
  stage: {
    name: string
  } | null
  leadSourceRef: {
    slug: string | null
    name: string | null
  } | null
}

interface DashboardClosedDealDurationRow {
  createdAt: Date
  closedAt: Date | null
}

async function fetchDealGroupStats(
  baseWhere: DealWhereClause,
  createdAtFilter: DealWhereClause
): Promise<DealGroupStats> {
  const managers = new Map<string | null, { count: number; valueCents: bigint }>()
  const leadSources = new Map<string | null, { count: number; valueCents: bigint }>()
  const branches = new Map<string | null, { count: number; valueCents: bigint }>()
  const priorities = new Map<string, number>()
  const stages = new Map<string, { count: number; valueCents: bigint; pipelineId: string }>()

  const openDealsWhere: DealWhereClause = {
    ...baseWhere,
    ...createdAtFilter,
    NOT: {
      OR: [
        { status: { in: ["won", "lost"] } },
        { stage: buildClosedStageWhere() },
      ],
    },
  }
  const allDealsWhere: DealWhereClause = { ...baseWhere, ...createdAtFilter }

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
        name: member.user.name || "Noma'lum",
        dealCount: stats?.count || 0,
        totalValueCents: Number(stats?.valueCents || 0),
      },
    ]
  }

  const members = (await prisma.workspaceMember.findMany({
    where: {
      workspaceId,
      ...(branchIdFilter ? { branchId: branchIdFilter } : {}),
    },
    select: {
      userId: true,
      user: { select: { id: true, name: true } },
    },
  })) as DashboardWorkspaceMemberRow[]

  return members
    .map((member: DashboardWorkspaceMemberRow) => {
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

    const visibleSources = (await prisma.leadSource.findMany({
      where: {
        workspaceId,
        id: { in: visibleSourceIds },
      },
      select: { id: true, name: true },
    })) as DashboardLeadSourceRow[]

    return visibleSources
      .map((source: DashboardLeadSourceRow) => {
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

  const sources = (await prisma.leadSource.findMany({
    where: { workspaceId },
    select: { id: true, name: true },
  })) as DashboardLeadSourceRow[]

  return sources
    .map((source: DashboardLeadSourceRow) => {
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
  wonByBranch: Map<string | null, bigint>
) {
  const allBranches = (await prisma.branch.findMany({
    where: { workspaceId },
    select: { id: true, name: true },
  })) as DashboardBranchRow[]
  
  return {
    allBranches,
    branches: allBranches.map((branch: DashboardBranchRow) => {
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
  groupedStats: DealGroupStats
): Promise<{ pipelineStats: PipelineStats[]; allPipelines: { id: string; name: string }[] }> {
  const pipelinesWhere: {
    workspaceId: string
    deletedAt: null
    NOT: { name: { startsWith: string } }
    id?: string
  } = {
    workspaceId,
    deletedAt: null,
    NOT: { name: { startsWith: INTERNAL_PIPELINE_NAME_PREFIX } },
  }
  if (pipelineIdFilter) pipelinesWhere.id = pipelineIdFilter

  const [pipelines, allPipelinesList] = (await Promise.all([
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
        NOT: { name: { startsWith: INTERNAL_PIPELINE_NAME_PREFIX } },
      },
      select: { id: true, name: true },
      orderBy: { createdAt: "asc" },
    }),
  ])) as [DashboardPipelineRow[], DashboardPipelineListRow[]]

  const allPipelines = allPipelinesList.map((pipeline: DashboardPipelineListRow) => ({
    id: pipeline.id,
    name: pipeline.name,
  }))
  const pipelineStats: PipelineStats[] = pipelines.map((pipeline: DashboardPipelineRow) => {
    const stages: StageStats[] = pipeline.stages.map((stage: DashboardPipelineStageRow) => {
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
  baseWhere: DealWhereClause,
  createdAtFilter: DealWhereClause,
  closedAtFilter: DealWhereClause
): Promise<DealAggregates> {
  const wonDealsWhere: DealWhereClause = {
    ...baseWhere,
    ...closedAtFilter,
    OR: [
      { status: "won" },
      { stage: buildWonStageWhere() },
    ],
  }
  const lostDealsWhere: DealWhereClause = {
    ...baseWhere,
    ...closedAtFilter,
    OR: [
      { status: "lost" },
      { stage: buildLostStageWhere() },
    ],
  }
  const openDealsWhere: DealWhereClause = {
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
  const wonDealsWhere: DealWhereClause = {
    ...buildBaseWhere(
      filters.workspaceId,
      filters.branchIdFilter,
      filters.canViewAllDeals,
      filters.userId,
      filters.pipelineIdFilter
    ),
    closedAt: { not: null },
    ...(filters.period !== "all" ? { closedAt: { gte: start, lte: end } } : {}),
    OR: [
      { status: "won" },
      { stage: buildWonStageWhere() },
    ],
  }

  const closedWonDeals = (await prisma.deal.findMany({
    where: wonDealsWhere,
    select: {
      createdAt: true,
      closedAt: true,
    },
  })) as DashboardClosedDealDurationRow[]

  if (closedWonDeals.length === 0) {
    return 0
  }

  const totalDurationMs = closedWonDeals.reduce((sum, deal) => {
    if (!deal.closedAt) {
      return sum
    }

    return sum + Math.max(0, deal.closedAt.getTime() - deal.createdAt.getTime())
  }, 0)

  return totalDurationMs / closedWonDeals.length / MS_PER_DAY
}

async function fetchPrevPeriodStats(
  baseWhere: DealWhereClause,
  prevClosedAtFilter: DealWhereClause,
  prevCreatedAtFilter: DealWhereClause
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
    prevWonCount:
      typeof prevWonAgg._count === "object" && prevWonAgg._count !== null
        ? prevWonAgg._count.id ?? 0
        : 0,
    prevWonValueCents:
      typeof prevWonAgg._sum === "object" && prevWonAgg._sum !== null
        ? Number(prevWonAgg._sum.valueCents || 0)
        : 0,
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

  const [errorCount, recentErrors] = (await Promise.all([
    prisma.webhookLog.count({
      where: { workspaceId, status: "error", createdAt: { gte: twentyFourHoursAgo } },
    }),
    prisma.webhookLog.findMany({
      where: { workspaceId, status: "error" },
      orderBy: { createdAt: "desc" },
      take: DEFAULT_RECENT_ERRORS_LIMIT,
      select: { id: true, message: true, provider: true, createdAt: true },
    }),
  ])) as [number, DashboardWebhookErrorRow[]]

  return {
    count: errorCount,
    recentErrors: recentErrors.map((error: DashboardWebhookErrorRow) => ({
      id: error.id,
    message: error.message || "Noma'lum xatolik",
      provider: error.provider,
      createdAt: error.createdAt,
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
  const activities = (await prisma.auditLog.findMany({
    where: {
      workspaceId,
      ...(period !== "all" ? { createdAt: { gte: start, lte: end } } : {}),
      ...(!canViewAllDeals ? { userId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: DEFAULT_RECENT_ACTIVITIES_LIMIT,
    include: { user: { select: { name: true } } },
  })) as DashboardActivityRow[]

  return activities.map((activity: DashboardActivityRow) => ({
    id: activity.id,
    action: activity.action,
    entityType: activity.entityType || "unknown",
    entityId: activity.entityId || "unknown",
    details: activity.payload,
    createdAt: activity.createdAt,
    user: { name: activity.user?.name || "Tizim" },
  }))
}

async function fetchTopDeals(
  baseWhere: DealWhereClause,
  createdAtFilter: DealWhereClause
) {
  const topDeals = (await prisma.deal.findMany({
    where: { ...baseWhere, ...createdAtFilter, status: "open" },
    orderBy: { valueCents: "desc" },
    take: DEFAULT_TOP_DEALS_LIMIT,
    include: {
      contact: { select: { name: true } },
      stage: { select: { name: true } },
      leadSourceRef: { select: { slug: true, name: true } },
    },
  })) as DashboardTopDealRow[]

  return topDeals.map((deal: DashboardTopDealRow) => ({
    id: deal.id,
    name: deal.title,
    valueCents: deal.valueCents,
    contactName: deal.contact?.name || "Mijoz biriktirilmagan",
    stageName: deal.stage?.name || "Bosqich yo'q",
    leadSourceSlug: deal.leadSourceRef?.slug ?? null,
    leadSourceName: deal.leadSourceRef?.name ?? null,
  }))
}

function generateForecast(period: string, startOfToday: Date, end: Date): ForecastPoint[] {
  const forecast: ForecastPoint[] = []
  const forecastBase = period === "all" || period === "thisYear" ? new Date(startOfToday) : new Date(end)
  
  for (let i = DEFAULT_FORECAST_DAYS - 1; i >= 0; i--) {
    const d = new Date(forecastBase)
    d.setDate(d.getDate() - i)
    const date = d.toISOString().slice(0, 10)
    forecast.push({
      date,
      name: d.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
      value: 0,
      won: 0,
    })
  }
  
  return forecast
}

async function fillForecastValues(
  forecast: ForecastPoint[],
  filters: DashboardFilters,
  baseWhere: DealWhereClause,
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
    if (!deal.closedAt) {
      continue
    }

    const key = localDayKey(deal.closedAt)
    wonCountsByDay.set(key, (wonCountsByDay.get(key) || 0) + 1)
  }

  const result: ForecastPoint[] = [...forecast]
  for (let i = 0; i < result.length; i++) {
    const dayStart = new Date(windowStart.getTime() + i * MS_PER_DAY)
    const key = localDayKey(dayStart)
    result[i] = {
      ...result[i],
      value: countsByDay.get(key) || 0,
      won: wonCountsByDay.get(key) || 0,
    }
  }

  return result
}

export async function fetchDashboardStatsOptimized(filters: DashboardFilters): Promise<DashboardStatsResponse> {
  const startedAt = Date.now()
  const sentryAttributes = buildDashboardSpanAttributes(filters)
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
    taskCalendar,
    errorStats,
    recentActivities,
    topDeals,
  ] = await runDashboardSpan("dashboard.stats.primary_queries", sentryAttributes, () =>
    Promise.all([
      fetchDealGroupStats(baseWhere, createdAtFilter),
      fetchDealAggregates(baseWhere, createdAtFilter, closedAtFilter),
      fetchWonAvgDealDurationDays(filters, start, end),
      fetchPrevPeriodStats(baseWhere, prevClosedAtFilter, prevCreatedAtFilter),
      fetchTaskStats(filters),
      fetchTaskCalendarStats(filters, now),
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
  )
  const afterPrimaryQueriesAt = Date.now()

  const [
    { pipelineStats, allPipelines },
    managers,
    leadSources,
    branchData,
  ] = await runDashboardSpan("dashboard.stats.secondary_queries", sentryAttributes, () =>
    Promise.all([
      fetchPipelineStatsFromGrouped(
        filters.workspaceId,
        filters.pipelineIdFilter,
        groupedStats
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
        dealAggregates.wonByBranch
      ),
    ])
  )
  const afterSecondaryQueriesAt = Date.now()

  const wonValueCents = Number(dealAggregates.wonValueCents)
  const wonCountTrend = calcTrend(dealAggregates.wonCount, prevPeriodStats.prevWonCount)
  const winRate = dealAggregates.wonCount + dealAggregates.lostCount > 0 
    ? (dealAggregates.wonCount / (dealAggregates.wonCount + dealAggregates.lostCount)) * 100 
    : 0
  const wonValueTrend = calcTrend(wonValueCents, prevPeriodStats.prevWonValueCents)
  const totalOpenCountTrend = calcTrend(dealAggregates.openCount, prevPeriodStats.prevOpenCount)

  const forecastBase = filters.period === "all" || filters.period === "thisYear" ? new Date(startOfToday) : new Date(end)
  const [forecast, targetStats, employeePresenceHeatmap] = await Promise.all([
    runDashboardSpan("dashboard.stats.forecast", sentryAttributes, () =>
      fillForecastValues(
        generateForecast(filters.period, startOfToday, end),
        filters,
        baseWhere,
        forecastBase
      )
    ),
    runDashboardSpan("dashboard.stats.target", sentryAttributes, () =>
      fetchTargetStats(
        filters.workspaceId,
        filters.period,
        start,
        end,
        now,
        wonValueCents,
        baseWhere
      )
    ),
    runDashboardSpan("dashboard.stats.presence_heatmap", sentryAttributes, () =>
      fetchEmployeePresenceHeatmap(filters, now)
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
    taskCalendar,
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
    employeePresenceHeatmap,
    topDeals,
    recentActivities,
  }

  const totalMs = Date.now() - startedAt
  const statsLatencyLogData = {
    workspaceId: filters.workspaceId,
    period: filters.period,
    pipelineIdFilter: filters.pipelineIdFilter,
    branchIdFilter: filters.branchIdFilter,
    totalMs,
    primaryQueriesMs: afterPrimaryQueriesAt - startedAt,
    secondaryQueriesMs: afterSecondaryQueriesAt - afterPrimaryQueriesAt,
    forecastAndTargetMs: afterForecastAndTargetAt - afterSecondaryQueriesAt,
  }
  recordDashboardLatencyMeasurements(statsLatencyLogData)
  if (totalMs > DASHBOARD_STATS_WARN_MS) {
    logger.warn(
      statsLatencyLogData,
      "[dashboard] slow stats request"
    )
  } else if (totalMs > DASHBOARD_STATS_NOTICE_MS) {
    logger.info(statsLatencyLogData, "[dashboard] stats latency notice")
  }

  return response
}
