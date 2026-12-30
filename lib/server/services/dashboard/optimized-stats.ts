import { prisma } from "@/lib/server/db"
import { logger } from "@/lib/server/logger"
import {
  DashboardFilters,
  DashboardStatsResponse,
  type DealWhereClause,
  type TaskWhereClause,
  getZonedPeriodBoundaries,
  buildBaseWhere,
  calcTrend,
  PipelineStats,
  StageStats,
  TaskStats,
  ForecastPoint,
} from "./types"
import {
  MS_PER_DAY,
  DEFAULT_TOP_DEALS_LIMIT,
  DEFAULT_FORECAST_DAYS,
} from "./constants"
import {
  buildCurrencyWhere,
  buildLostDealWhere,
  buildOpenDealWhere,
  buildWonDealWhere,
  isSameCurrency,
} from "@/lib/server/services/analytics/deal-outcome"
import {
  addZonedDays,
  formatUzDayMonthLabel,
  normalizeTimeZone,
  startOfZonedDay,
  zonedDayKey,
} from "@/lib/server/services/analytics/time-zone"
import { DEFAULT_WORKSPACE_LOCALIZATION } from "@/lib/shared/workspace-modules"
import { LIVE_PARENT_TASK_WHERE } from "@/lib/server/services/task/task.repository"
import { fetchTargetStats } from "./target-stats"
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

function resolveTimeZone(filters: DashboardFilters): string {
  return normalizeTimeZone(filters.timeZone ?? DEFAULT_WORKSPACE_LOCALIZATION.timezone)
}

function resolveCurrency(filters: DashboardFilters): string {
  return (filters.currency || DEFAULT_WORKSPACE_LOCALIZATION.defaultCurrency).toUpperCase()
}

function buildDateFilters(filters: DashboardFilters, timeZone: string, now: Date): DateFilters {
  const { start, end, prevStart, prevEnd } = getZonedPeriodBoundaries(
    filters.period,
    timeZone,
    filters.customStartDate,
    filters.customEndDate,
    now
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

async function fetchTaskStats(filters: DashboardFilters, timeZone: string, now: Date): Promise<TaskStats> {
  const startOfToday = startOfZonedDay(now, timeZone)
  const startOfTomorrow = addZonedDays(now, 1, timeZone)
  const startOfDayAfterTomorrow = addZonedDays(now, 2, timeZone)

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

export function buildTaskBaseWhere(
  filters: Pick<DashboardFilters, "workspaceId" | "userId" | "branchIdFilter" | "canViewAllTasks">,
  options: { onlyOpen: boolean }
): TaskWhereClause {
  const taskBaseWhere: TaskWhereClause = {
    workspaceId: filters.workspaceId,
    deletedAt: null,
  }
  const andFilters: TaskWhereClause[] = [LIVE_PARENT_TASK_WHERE]

  if (options.onlyOpen) {
    taskBaseWhere.isDone = false
  }

  if (filters.branchIdFilter) {
    const { workspaceId, branchIdFilter: branchId } = filters
    andFilters.push({
      OR: [
        { branchId },
        { deal: { branchId } },
        // Filiali yozilmagan vazifa (lid, kontakt yoki oddiy vazifa) mas'ul xodimning filialiga hisoblanadi
        {
          branchId: null,
          AND: [
            { OR: [{ dealId: null }, { deal: { branchId: null } }] },
            { owner: { memberships: { some: { workspaceId, branchId } } } },
          ],
        },
      ],
    })
  }

  // Vazifalar ko'rinishi tasks:view_all huquqiga bog'liq (deals:view_all emas)
  if (!filters.canViewAllTasks) {
    andFilters.push({
      OR: [
        { ownerId: filters.userId },
        { assignees: { some: { id: filters.userId } } },
      ],
    })
  }

  taskBaseWhere.AND = andFilters

  return taskBaseWhere
}

interface DealAggregates {
  wonCount: number
  wonValueCents: bigint
  lostCount: number
  openCount: number
  openValueCents: bigint
  /** Davrda yaratilgan barcha bitimlar (keyin yopilganlari ham) */
  createdCount: number
  createdValueCents: bigint
  wonByBranch: Map<string | null, bigint>
  /** Asosiy valyutadan boshqa valyutadagi (summaga qo'shilmagan) bitimlar soni */
  otherCurrencyCreatedCount: number
  otherCurrencyWonCount: number
}

interface DealGroupStats extends DealAggregates {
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

interface DashboardTopDealRow {
  id: string
  pipelineId: string
  title: string
  valueCents: number
  currency: string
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

type GroupKey = string | null

/** groupBy natijasini kalit bo'yicha jamlaydi: son — barcha valyutalar, summa — faqat asosiy valyuta */
function accumulateGroup(
  target: Map<GroupKey, { count: number; valueCents: bigint }>,
  key: GroupKey,
  count: number,
  valueCents: number | null,
  includeValue: boolean
) {
  const current = target.get(key) ?? { count: 0, valueCents: BigInt(0) }
  current.count += count
  if (includeValue) current.valueCents += BigInt(Math.round(Number(valueCents || 0)))
  target.set(key, current)
}

async function fetchDealGroupStats(
  workspaceId: string,
  baseWhere: DealWhereClause,
  createdAtFilter: DealWhereClause,
  closedAtFilter: DealWhereClause,
  currency: string
): Promise<DealGroupStats> {
  const managers = new Map<string | null, { count: number; valueCents: bigint }>()
  const leadSources = new Map<string | null, { count: number; valueCents: bigint }>()
  const branches = new Map<string | null, { count: number; valueCents: bigint }>()
  const priorities = new Map<string, number>()
  const stages = new Map<string, { count: number; valueCents: bigint; pipelineId: string }>()
  const wonByBranch = new Map<string | null, bigint>()

  const openDealsWhere: DealWhereClause = {
    ...baseWhere,
    ...createdAtFilter,
    AND: [buildOpenDealWhere()],
  }
  const allDealsWhere: DealWhereClause = { ...baseWhere, ...createdAtFilter }
  const wonDealsWhere: DealWhereClause = {
    ...baseWhere,
    ...closedAtFilter,
    AND: [buildWonDealWhere()],
  }
  const lostDealsWhere: DealWhereClause = {
    ...baseWhere,
    ...closedAtFilter,
    AND: [buildLostDealWhere()],
  }

  const [
    openRows,
    sourceRows,
    priorityRows,
    stageRows,
    wonRows,
    lostCount,
    branchMembers,
  ] = await Promise.all([
    prisma.deal.groupBy({
      by: ["ownerId", "branchId", "currency"],
      where: openDealsWhere,
      _count: { _all: true },
      _sum: { valueCents: true },
    }),
    prisma.deal.groupBy({
      by: ["leadSourceId", "currency"],
      where: allDealsWhere,
      _count: { _all: true },
      _sum: { valueCents: true },
    }),
    prisma.deal.groupBy({
      by: ["priority"],
      where: openDealsWhere,
      _count: { _all: true },
    }),
    prisma.deal.groupBy({
      by: ["stageId", "pipelineId", "currency"],
      where: allDealsWhere,
      _count: { _all: true },
      _sum: { valueCents: true },
    }),
    prisma.deal.groupBy({
      by: ["ownerId", "branchId", "currency"],
      where: wonDealsWhere,
      _count: { _all: true },
      _sum: { valueCents: true },
    }),
    prisma.deal.count({ where: lostDealsWhere }),
    prisma.workspaceMember.findMany({
      where: { workspaceId, branchId: { not: null } },
      select: { userId: true, branchId: true },
    }),
  ])

  // buildDealBranchWhere bilan bir xil qoida: filiali yozilmagan bitim mas'ulning filialiga hisoblanadi
  const branchByOwner = new Map<string | null, string | null>(
    branchMembers.map((member) => [member.userId, member.branchId])
  )
  const resolveBranchId = (row: { branchId: string | null; ownerId: string | null }) =>
    row.branchId ?? branchByOwner.get(row.ownerId) ?? null

  let openCount = 0
  let openValueCents = BigInt(0)

  for (const row of openRows) {
    const matches = isSameCurrency(row.currency, currency)
    openCount += row._count._all
    if (matches) {
      openValueCents += BigInt(Math.round(Number(row._sum.valueCents || 0)))
    }
    accumulateGroup(managers, row.ownerId, row._count._all, row._sum.valueCents, matches)
    accumulateGroup(branches, resolveBranchId(row), row._count._all, row._sum.valueCents, matches)
  }

  for (const row of sourceRows) {
    accumulateGroup(leadSources, row.leadSourceId, row._count._all, row._sum.valueCents, isSameCurrency(row.currency, currency))
  }

  for (const row of priorityRows) {
    const priorityKey = row.priority || "none"
    priorities.set(priorityKey, row._count._all)
  }

  let createdCount = 0
  let createdValueCents = BigInt(0)
  let otherCurrencyCreatedCount = 0
  for (const row of stageRows) {
    const current = stages.get(row.stageId) ?? { count: 0, valueCents: BigInt(0), pipelineId: row.pipelineId }
    current.count += row._count._all
    createdCount += row._count._all
    if (isSameCurrency(row.currency, currency)) {
      const valueCents = BigInt(Math.round(Number(row._sum.valueCents || 0)))
      current.valueCents += valueCents
      createdValueCents += valueCents
    } else {
      otherCurrencyCreatedCount += row._count._all
    }
    stages.set(row.stageId, current)
  }

  let wonCount = 0
  let wonValueCents = BigInt(0)
  let otherCurrencyWonCount = 0
  for (const row of wonRows) {
    wonCount += row._count._all
    if (!isSameCurrency(row.currency, currency)) {
      otherCurrencyWonCount += row._count._all
      continue
    }
    const valueCents = BigInt(Math.round(Number(row._sum.valueCents || 0)))
    wonValueCents += valueCents
    const branchId = resolveBranchId(row)
    wonByBranch.set(branchId, (wonByBranch.get(branchId) ?? BigInt(0)) + valueCents)
  }

  return {
    managers,
    leadSources,
    branches,
    priorities,
    stages,
    wonCount,
    wonValueCents,
    lostCount,
    openCount,
    openValueCents,
    createdCount,
    createdValueCents,
    wonByBranch,
    otherCurrencyCreatedCount,
    otherCurrencyWonCount,
  }
}

async function fetchManagerStatsFromGrouped(
  groupedStats: DealGroupStats,
  workspaceId: string,
  branchIdFilter?: string,
  canViewAllDeals: boolean = true,
  userId?: string
) {
  const members = (await prisma.workspaceMember.findMany({
    where: {
      workspaceId,
      ...(!canViewAllDeals && userId ? { userId } : {}),
      ...(branchIdFilter ? { branchId: branchIdFilter } : {}),
    },
    select: {
      userId: true,
      user: { select: { id: true, name: true } },
    },
  })) as DashboardWorkspaceMemberRow[]

  const names = new Map<string | null, string | null>(members.map((member) => [member.userId, member.user.name]))
  // Bitim filiali mas'ulning filialidan farq qilishi yoki mas'ul ishdan ketgan bo'lishi mumkin —
  // ularning bitimlari ham qatorda chiqadi, aks holda jami son bitimlar kartasidan kam bo'lardi
  const otherOwnerIds = [...groupedStats.managers.keys()].filter((id): id is string => id !== null && !names.has(id))
  if (otherOwnerIds.length > 0) {
    const users: { id: string; name: string | null }[] = await prisma.user.findMany({
      where: { id: { in: otherOwnerIds } },
      select: { id: true, name: true },
    })
    const nameById = new Map(users.map((user) => [user.id, user.name]))
    for (const id of otherOwnerIds) names.set(id, nameById.get(id) ?? null)
  }
  if (groupedStats.managers.has(null)) names.set(null, "Mas'ulsiz")

  return [...names]
    .map(([id, name]) => {
      const stats = groupedStats.managers.get(id)
      return {
        id: id ?? "",
        name: name || "Noma'lum",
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

  const sources = (await prisma.leadSource.findMany({
    where: { workspaceId, ...(canViewAllDeals ? {} : { id: { in: visibleSourceIds } }) },
    select: { id: true, name: true },
  })) as DashboardLeadSourceRow[]

  const names = new Map<string | null, string>(sources.map((source) => [source.id, source.name]))
  if (groupedStats.leadSources.has(null)) names.set(null, "Manbasiz")

  return [...names]
    .map(([id, name]) => {
      const stats = groupedStats.leadSources.get(id)
      return {
        id: id ?? "",
        name,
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
    branches: allBranches
      .map((branch: DashboardBranchRow) => {
        const stats = groupedStats.branches.get(branch.id)
        return {
          id: branch.id,
          name: branch.name,
          dealCount: stats?.count || 0,
          totalValueCents: Number(stats?.valueCents || 0),
          wonValueCents: Number(wonByBranch.get(branch.id) || 0),
        }
      })
      .sort((a, b) => b.wonValueCents - a.wonValueCents || b.dealCount - a.dealCount),
  }
}

async function fetchPipelineStatsFromGrouped(
  workspaceId: string,
  pipelineIdFilter: string | undefined,
  groupedStats: DealGroupStats
): Promise<{ pipelineStats: PipelineStats[]; allPipelines: { id: string; name: string }[] }> {
  // Lid va ariza voronkalarida bitim bo'lmaydi — ular bitim voronkasi va filtrga aralashmasin
  const dealPipelinesWhere = {
    workspaceId,
    entityType: "deals",
    deletedAt: null,
    NOT: { name: { startsWith: INTERNAL_PIPELINE_NAME_PREFIX } },
  }

  const [pipelines, allPipelinesList] = (await Promise.all([
    prisma.pipeline.findMany({
      where: { ...dealPipelinesWhere, ...(pipelineIdFilter ? { id: pipelineIdFilter } : {}) },
      include: {
        stages: {
          where: { deletedAt: null },
          orderBy: { order: "asc" },
        },
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.pipeline.findMany({
      where: dealPipelinesWhere,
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
    closedAt: filters.period !== "all" ? { gte: start, lte: end } : { not: null },
    AND: [buildWonDealWhere()],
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
  prevCreatedAtFilter: DealWhereClause,
  currency: string
) {
  const [prevWonRows, prevCreatedCount] = await Promise.all([
    prisma.deal.groupBy({
      by: ["currency"],
      where: {
        ...baseWhere,
        ...prevClosedAtFilter,
        AND: [buildWonDealWhere()],
      },
      _count: { _all: true },
      _sum: { valueCents: true },
    }),
    prisma.deal.count({ where: { ...baseWhere, ...prevCreatedAtFilter } }),
  ])

  let prevWonCount = 0
  let prevWonValueCents = 0
  for (const row of prevWonRows) {
    prevWonCount += row._count._all
    if (isSameCurrency(row.currency, currency)) {
      prevWonValueCents += Number(row._sum.valueCents || 0)
    }
  }

  return {
    prevWonCount,
    prevWonValueCents,
    prevCreatedCount,
  }
}

async function fetchTopDeals(
  baseWhere: DealWhereClause,
  createdAtFilter: DealWhereClause,
  currency: string
) {
  // Qiymat bo'yicha saralash faqat bitta valyutada ma'noli — asosiy valyutadagi ochiq bitimlar
  const topDeals = (await prisma.deal.findMany({
    where: {
      ...baseWhere,
      ...createdAtFilter,
      AND: [buildOpenDealWhere(), buildCurrencyWhere(currency)],
    },
    orderBy: { valueCents: "desc" },
    take: DEFAULT_TOP_DEALS_LIMIT,
    select: {
      id: true,
      pipelineId: true,
      title: true,
      valueCents: true,
      currency: true,
      contact: { select: { name: true } },
      stage: { select: { name: true } },
      leadSourceRef: { select: { slug: true, name: true } },
    },
  })) as DashboardTopDealRow[]

  return topDeals.map((deal: DashboardTopDealRow) => ({
    id: deal.id,
    pipelineId: deal.pipelineId,
    name: deal.title,
    valueCents: deal.valueCents,
    currency: deal.currency,
    contactName: deal.contact?.name || "Mijoz biriktirilmagan",
    stageName: deal.stage?.name || "Bosqich yo'q",
    leadSourceSlug: deal.leadSourceRef?.slug ?? null,
    leadSourceName: deal.leadSourceRef?.name ?? null,
  }))
}

/**
 * Prognoz grafigi: `anchor` tushgan mahalliy kun bilan tugaydigan oxirgi N kun
 * (workspace timezone'ida, o'zbekcha oy yorliqlari bilan).
 */
function buildForecastDays(anchor: Date, timeZone: string): { dayStart: Date; key: string; label: string }[] {
  const days: { dayStart: Date; key: string; label: string }[] = []
  for (let i = DEFAULT_FORECAST_DAYS - 1; i >= 0; i--) {
    const dayStart = addZonedDays(anchor, -i, timeZone)
    days.push({
      dayStart,
      key: zonedDayKey(dayStart, timeZone),
      label: formatUzDayMonthLabel(dayStart, timeZone),
    })
  }
  return days
}

async function fetchForecast(
  baseWhere: DealWhereClause,
  anchor: Date,
  timeZone: string
): Promise<ForecastPoint[]> {
  const days = buildForecastDays(anchor, timeZone)
  const windowStart = days[0]?.dayStart ?? startOfZonedDay(anchor, timeZone)
  const windowEnd = addZonedDays(anchor, 1, timeZone)

  const [createdDeals, wonDeals] = await Promise.all([
    prisma.deal.findMany({
      where: {
        ...baseWhere,
        createdAt: { gte: windowStart, lt: windowEnd },
      },
      select: { createdAt: true },
    }),
    prisma.deal.findMany({
      where: {
        ...baseWhere,
        closedAt: { gte: windowStart, lt: windowEnd },
        AND: [buildWonDealWhere()],
      },
      select: { closedAt: true },
    }),
  ])

  const countsByDay = new Map<string, number>()
  for (const deal of createdDeals) {
    const key = zonedDayKey(deal.createdAt, timeZone)
    countsByDay.set(key, (countsByDay.get(key) || 0) + 1)
  }

  const wonCountsByDay = new Map<string, number>()
  for (const deal of wonDeals) {
    if (!deal.closedAt) {
      continue
    }

    const key = zonedDayKey(deal.closedAt, timeZone)
    wonCountsByDay.set(key, (wonCountsByDay.get(key) || 0) + 1)
  }

  return days.map((day) => ({
    date: day.key,
    name: day.label,
    value: countsByDay.get(day.key) || 0,
    won: wonCountsByDay.get(day.key) || 0,
  }))
}

export async function fetchDashboardStatsOptimized(filters: DashboardFilters): Promise<DashboardStatsResponse> {
  const startedAt = Date.now()
  const now = new Date()
  const timeZone = resolveTimeZone(filters)
  const currency = resolveCurrency(filters)
  const sentryAttributes = buildDashboardSpanAttributes(filters)
  const dateFilters = buildDateFilters(filters, timeZone, now)
  const { createdAtFilter, closedAtFilter, prevClosedAtFilter, prevCreatedAtFilter, start, end } = dateFilters

  const baseWhere = buildBaseWhere(
    filters.workspaceId,
    filters.branchIdFilter,
    filters.canViewAllDeals,
    filters.userId,
    filters.pipelineIdFilter
  )

  const [
    groupedStats,
    avgDealDurationDays,
    prevPeriodStats,
    tasks,
    topDeals,
  ] = await runDashboardSpan("dashboard.stats.primary_queries", sentryAttributes, () =>
    Promise.all([
      fetchDealGroupStats(filters.workspaceId, baseWhere, createdAtFilter, closedAtFilter, currency),
      fetchWonAvgDealDurationDays(filters, start, end),
      fetchPrevPeriodStats(baseWhere, prevClosedAtFilter, prevCreatedAtFilter, currency),
      fetchTaskStats(filters, timeZone, now),
      fetchTopDeals(baseWhere, createdAtFilter, currency),
    ])
  )
  const dealAggregates: DealAggregates = groupedStats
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
  const createdCountTrend = calcTrend(dealAggregates.createdCount, prevPeriodStats.prevCreatedCount)

  // Davr tugash nuqtasi eksklyuziv bo'lishi mumkin (kecha, o'tgan oy) — oxirgi kun ichidagi lahza
  const forecastAnchor =
    filters.period === "all" || filters.period === "thisYear"
      ? now
      : new Date(Math.min(now.getTime(), end.getTime() - 1))
  const [forecast, targetStats] = await Promise.all([
    runDashboardSpan("dashboard.stats.forecast", sentryAttributes, () =>
      fetchForecast(baseWhere, forecastAnchor, timeZone)
    ),
    runDashboardSpan("dashboard.stats.target", sentryAttributes, () =>
      fetchTargetStats({
        workspaceId: filters.workspaceId,
        period: filters.period,
        start,
        end,
        now,
        periodWonValueCents: wonValueCents,
        baseWhere,
        branchIdFilter: filters.branchIdFilter,
        currency,
        timeZone,
        userId: filters.userId,
        canViewAllDeals: filters.canViewAllDeals,
      })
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
    wonCount: dealAggregates.wonCount,
    wonCountTrend,
    wonValueCents,
    wonValueTrend,
    totalOpenValueCents: Number(dealAggregates.openValueCents),
    totalOpenCount: dealAggregates.openCount,
    createdCount: dealAggregates.createdCount,
    createdCountTrend,
    createdValueCents: Number(dealAggregates.createdValueCents),
    winRate,
    avgDealDurationDays,
    targetStats,
    topDeals,
    currency,
    otherCurrencyCreatedCount: dealAggregates.otherCurrencyCreatedCount,
    otherCurrencyWonCount: dealAggregates.otherCurrencyWonCount,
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
