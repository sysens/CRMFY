import { buildDealBranchWhere } from "@/lib/server/services/analytics/deal-outcome"
import {
  addZonedDays,
  startOfZonedDay,
  startOfZonedMonth,
  startOfZonedYear,
  zonedDateKeyToUtc,
} from "@/lib/server/services/analytics/time-zone"

export interface StageStats {
  stageId: string
  stageName: string
  stageColor: string
  stageOrder: number
  count: number
  totalValueCents: number
}

export interface PipelineStats {
  pipelineId: string
  pipelineName: string
  totalValueCents: number
  dealCount: number
  stages: StageStats[]
}

export interface TaskStats {
  overdueCount: number
  todayCount: number
  tomorrowCount: number
  totalPendingCount: number
}

export interface TaskCalendarItem {
  id: string
  title: string
  dueAt: string
  /** Muddat workspace timezone'ida: "YYYY-MM-DD HH:mm" */
  dueAtLocal: string
  isDone: boolean
  createdAt: string
}

export interface TaskCalendarStats {
  year: number
  monthIndex: number
  tasks: TaskCalendarItem[]
}

export interface ManagerStats {
  /** Mas'ulsiz bitimlar qatorida — bo'sh satr */
  id: string
  name: string
  dealCount: number
  totalValueCents: number
}

export interface SourceStats {
  /** Manbasiz bitimlar qatorida — bo'sh satr */
  id: string
  name: string
  dealCount: number
  totalValueCents: number
}

export interface ForecastPoint {
  date: string
  name: string
  value: number
  won: number
}

export interface BranchStats {
  id: string
  name: string
  dealCount: number
  totalValueCents: number
  wonValueCents: number
}

export interface PriorityStats {
  priority: string
  count: number
}

export interface ErrorStats {
  count: number
  recentErrors: { id: string; message: string; provider: string; createdAt: Date }[]
}

export interface TopDeal {
  id: string
  pipelineId: string
  name: string
  valueCents: number
  currency?: string
  contactName: string
  stageName: string
  leadSourceSlug?: string | null
  leadSourceName?: string | null
}

export interface RecentActivity {
  id: string
  action: string
  entityType: string
  entityId: string
  details: unknown
  createdAt: Date
  user: { name: string }
}

export interface TargetStats {
  targetCents: number
  actualCents: number
  fulfillment: number
  period: string
  /** Rejaning o'z sanalari (YYYY-MM-DD) — tanlangan davrdan farq qilishi mumkin */
  startDate: string
  endDate: string
  /** `actual` hali kelmagan kunlarda null */
  chartData?: { date: string; actual: number | null; target: number }[]
  performers?: {
    userId: string
    name: string
    roleLabel: string
    actualCents: number
    targetCents: number
    fulfillment: number
    sharePercent: number
    /** Shaxsiy reja davri asosiy rejanikidan farq qilsa: `fulfillment` shu davr bo'yicha */
    targetPeriod?: string
  }[]
}

export interface EmployeePresenceHeatmapDay {
  date: string
  count: number
  level: number
  pauses: EmployeePresencePauseInterval[]
}

export interface EmployeePresencePauseInterval {
  from: string
  minutes: number
  to: string
}

export interface EmployeePresenceHeatmapEmployee {
  userId: string
  name: string
  status: "ONLINE" | "AWAY" | "OFFLINE"
  totalMinutes: number
  activities: EmployeePresenceHeatmapDay[]
}

export interface EmployeePresenceHeatmapStats {
  year: number
  employees: EmployeePresenceHeatmapEmployee[]
}

/**
 * Dashboard statistikasi javobi.
 *
 * Eslatma: vazifalar kalendari (`/api/dashboard/task-calendar`) va xodimlar
 * davomati (`/api/dashboard/presence-heatmap`) alohida, kerak bo'lganda
 * yuklanadigan endpointlarga ko'chirilgan. Audit log va webhook xatolari
 * (recentActivities/errorStats) UI'da ishlatilmagani va maxfiy payload'larni
 * oshkor qilgani uchun javobdan olib tashlangan.
 */
export interface DashboardStatsResponse {
  pipelines: PipelineStats[]
  allPipelines: { id: string; name: string }[]
  allBranches: { id: string; name: string }[]
  tasks: TaskStats
  managers: ManagerStats[]
  leadSources: SourceStats[]
  forecast: ForecastPoint[]
  branches: BranchStats[]
  priorityStats: PriorityStats[]
  wonCount: number
  wonCountTrend: number
  /** Faqat workspace asosiy valyutasidagi bitimlar summasi */
  wonValueCents: number
  wonValueTrend: number
  /** Faqat workspace asosiy valyutasidagi ochiq bitimlar summasi */
  totalOpenValueCents: number
  totalOpenCount: number
  /** Davrda yaratilgan barcha bitimlar (keyin yopilganlari ham) */
  createdCount: number
  createdCountTrend: number
  createdValueCents: number
  winRate: number
  avgDealDurationDays: number
  targetStats: TargetStats | null
  topDeals: TopDeal[]
  /** Pul summalari shu valyutada (workspace defaultCurrency) */
  currency: string
  /** Summaga qo'shilmagan (boshqa valyutadagi) yaratilgan/yutilgan bitimlar soni */
  otherCurrencyCreatedCount: number
  otherCurrencyWonCount: number
}

export interface DashboardFilters {
  workspaceId: string
  userId: string
  canViewAllDeals: boolean
  /** tasks:view_all — barcha vazifalar (aks holda faqat o'zi mas'ul/ijrochi bo'lganlar) */
  canViewAllTasks?: boolean
  pipelineIdFilter?: string
  branchIdFilter?: string
  period: string
  /** @deprecated Kun chegaralari workspace timezone'ida hisoblanadi (`timeZone`) */
  tzOffsetMinutes: number
  /** Workspace IANA timezone (standart: UTC) */
  timeZone?: string
  /** Workspace asosiy valyutasi (standart: USD) */
  currency?: string
  customStartDate?: string
  customEndDate?: string
}

export interface PeriodBoundaries {
  start: Date
  end: Date
  prevStart: Date
  prevEnd: Date
}

type DashboardWhereScalar = string | number | boolean | Date | null
type DashboardWhereValue =
  | DashboardWhereScalar
  | DashboardWhereObject
  | DashboardWhereValue[]

interface DashboardWhereObject {
  [key: string]: DashboardWhereValue | undefined
}

export type DealWhereClause = DashboardWhereObject
export type TaskWhereClause = DashboardWhereObject

export function getPeriodBoundaries(
  period: string,
  tzOffsetMinutes: number,
  customStartDate?: string,
  customEndDate?: string
): PeriodBoundaries {
  const now = new Date()
  const safeTzOffsetMinutes = Number.isFinite(tzOffsetMinutes) ? tzOffsetMinutes : 0

  const getStartOfLocalDay = (date: Date) => {
    const d = new Date(date.getTime())
    d.setTime(d.getTime() - safeTzOffsetMinutes * 60_000)
    d.setUTCHours(0, 0, 0, 0)
    d.setTime(d.getTime() + safeTzOffsetMinutes * 60_000)
    return d
  }

  const parseLocalDateStart = (value: string): Date | null => {
    const trimmed = value.trim()
    if (!trimmed) return null
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed)
    if (!match) return null
    const year = Number(match[1])
    const month = Number(match[2])
    const day = Number(match[3])
    if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null
    if (month < 1 || month > 12 || day < 1 || day > 31) return null
    const utcMidnight = Date.UTC(year, month - 1, day)
    return new Date(utcMidnight + safeTzOffsetMinutes * 60_000)
  }

  const parseLocalDateEnd = (value: string): Date | null => {
    const start = parseLocalDateStart(value)
    if (!start) return null
    return new Date(start.getTime() + (24 * 60 * 60 * 1000) - 1)
  }

  let start: Date
  let end: Date = new Date(now)
  let prevStart: Date
  let prevEnd: Date

  const todayStart = getStartOfLocalDay(now)

  switch (period) {
    case "today":
      start = todayStart
      prevStart = new Date(start.getTime() - 24 * 60 * 60 * 1000)
      prevEnd = start
      break
    case "yesterday":
      start = new Date(todayStart.getTime() - 24 * 60 * 60 * 1000)
      end = todayStart
      prevStart = new Date(start.getTime() - 24 * 60 * 60 * 1000)
      prevEnd = start
      break
    case "last7days":
      start = new Date(todayStart.getTime() - 6 * 24 * 60 * 60 * 1000)
      prevStart = new Date(start.getTime() - 7 * 24 * 60 * 60 * 1000)
      prevEnd = start
      break
    case "thisMonth": {
      const localNow = new Date(now.getTime() - safeTzOffsetMinutes * 60_000)
      start = new Date(Date.UTC(localNow.getUTCFullYear(), localNow.getUTCMonth(), 1))
      start.setTime(start.getTime() + safeTzOffsetMinutes * 60_000)

      prevStart = new Date(Date.UTC(localNow.getUTCFullYear(), localNow.getUTCMonth() - 1, 1))
      prevStart.setTime(prevStart.getTime() + safeTzOffsetMinutes * 60_000)
      prevEnd = start
      break
    }
    case "lastMonth": {
      const lNow = new Date(now.getTime() - safeTzOffsetMinutes * 60_000)
      start = new Date(Date.UTC(lNow.getUTCFullYear(), lNow.getUTCMonth() - 1, 1))
      start.setTime(start.getTime() + safeTzOffsetMinutes * 60_000)
      end = new Date(Date.UTC(lNow.getUTCFullYear(), lNow.getUTCMonth(), 1))
      end.setTime(end.getTime() + safeTzOffsetMinutes * 60_000)

      prevStart = new Date(Date.UTC(lNow.getUTCFullYear(), lNow.getUTCMonth() - 2, 1))
      prevStart.setTime(prevStart.getTime() + safeTzOffsetMinutes * 60_000)
      prevEnd = start
      break
    }
    case "thisYear": {
      const lyNow = new Date(now.getTime() - safeTzOffsetMinutes * 60_000)
      start = new Date(Date.UTC(lyNow.getUTCFullYear(), 0, 1))
      start.setTime(start.getTime() + safeTzOffsetMinutes * 60_000)

      prevStart = new Date(Date.UTC(lyNow.getUTCFullYear() - 1, 0, 1))
      prevStart.setTime(prevStart.getTime() + safeTzOffsetMinutes * 60_000)
      prevEnd = start
      break
    }
    case "custom":
      if (customStartDate && customEndDate) {
        const parsedStart = parseLocalDateStart(customStartDate)
        const parsedEnd = parseLocalDateEnd(customEndDate)
        if (!parsedStart || !parsedEnd || parsedStart > parsedEnd) {
          start = new Date(todayStart.getTime() - 7 * 24 * 60 * 60 * 1000)
          prevStart = new Date(start.getTime() - 7 * 24 * 60 * 60 * 1000)
          prevEnd = start
          break
        }
        start = parsedStart
        end = parsedEnd
        const duration = end.getTime() - start.getTime()
        prevEnd = start
        prevStart = new Date(start.getTime() - duration)
      } else {
        start = new Date(todayStart.getTime() - 7 * 24 * 60 * 60 * 1000)
        prevStart = new Date(start.getTime() - 7 * 24 * 60 * 60 * 1000)
        prevEnd = start
      }
      break
    default:
      start = new Date(0)
      prevStart = new Date(0)
      prevEnd = new Date(0)
  }

  return { start, end, prevStart, prevEnd }
}

/** Davr "joriy" (hali tugamagan) bo'lsa — oldingi davr ham xuddi shuncha o'tgan vaqt bilan solishtiriladi */
const TO_DATE_PERIODS = new Set(["today", "last7days", "thisMonth", "thisYear"])

/**
 * Davr chegaralari workspace IANA timezone'ida.
 *
 * Trendlar uchun oldingi davr joriy davrning o'tgan qismiga teng uzunlikda olinadi
 * (masalan, oyning 10 kuni o'tgan bo'lsa — o'tgan oyning ham birinchi 10 kuni),
 * aks holda yarim davr to'liq davr bilan solishtirilib, trend doim manfiy chiqadi.
 */
export function getZonedPeriodBoundaries(
  period: string,
  timeZone: string,
  customStartDate?: string,
  customEndDate?: string,
  now: Date = new Date()
): PeriodBoundaries {
  const todayStart = startOfZonedDay(now, timeZone)
  let start: Date = new Date(0)
  let end: Date = new Date(now)
  let prevStart: Date = new Date(0)
  let prevEnd: Date = new Date(0)

  switch (period) {
    case "today":
      start = todayStart
      prevStart = addZonedDays(now, -1, timeZone)
      prevEnd = start
      break
    case "yesterday":
      start = addZonedDays(now, -1, timeZone)
      end = todayStart
      prevStart = addZonedDays(now, -2, timeZone)
      prevEnd = start
      break
    case "last7days":
      start = addZonedDays(now, -6, timeZone)
      prevStart = addZonedDays(now, -13, timeZone)
      prevEnd = start
      break
    case "thisMonth":
      start = startOfZonedMonth(now, timeZone)
      prevStart = startOfZonedMonth(now, timeZone, -1)
      prevEnd = start
      break
    case "lastMonth":
      start = startOfZonedMonth(now, timeZone, -1)
      end = startOfZonedMonth(now, timeZone)
      prevStart = startOfZonedMonth(now, timeZone, -2)
      prevEnd = start
      break
    case "thisYear":
      start = startOfZonedYear(now, timeZone)
      prevStart = startOfZonedYear(now, timeZone, -1)
      prevEnd = start
      break
    case "custom": {
      const parsedStart = customStartDate ? zonedDateKeyToUtc(customStartDate, timeZone) : null
      const parsedEndDay = customEndDate ? zonedDateKeyToUtc(customEndDate, timeZone) : null
      if (!parsedStart || !parsedEndDay || parsedStart > parsedEndDay) {
        start = addZonedDays(now, -7, timeZone)
        prevStart = addZonedDays(now, -14, timeZone)
        prevEnd = start
        break
      }
      start = parsedStart
      end = new Date(addZonedDays(parsedEndDay, 1, timeZone).getTime() - 1)
      const duration = end.getTime() - start.getTime()
      prevEnd = start
      prevStart = new Date(start.getTime() - duration)
      break
    }
    default:
      // "all" — butun davr
      break
  }

  if (TO_DATE_PERIODS.has(period)) {
    const elapsedMs = Math.max(0, end.getTime() - start.getTime())
    const equalWindowEnd = new Date(prevStart.getTime() + elapsedMs)
    prevEnd = equalWindowEnd < start ? equalWindowEnd : start
  }

  return { start, end, prevStart, prevEnd }
}

export function calcTrend(current: number, previous: number): number {
  const curr = Number(current) || 0
  const prev = Number(previous) || 0
  if (prev === 0) return curr > 0 ? 100 : 0
  const result = ((curr - prev) / prev) * 100
  if (!Number.isFinite(result)) return 0
  return Math.round(result * 100) / 100
}

export function buildBaseWhere(
  workspaceId: string,
  branchIdFilter: string | undefined,
  canViewAllDeals: boolean,
  userId: string,
  pipelineIdFilter?: string
): DealWhereClause {
  // Filial sharti `OR` kaliti bilan qo'shiladi: so'rovlar o'z shartini faqat `AND` orqali beradi
  const baseWhere: DealWhereClause = {
    workspaceId,
    deletedAt: null,
    ...(branchIdFilter ? buildDealBranchWhere(workspaceId, branchIdFilter) : {}),
  }
  if (pipelineIdFilter) baseWhere.pipelineId = pipelineIdFilter
  if (!canViewAllDeals) baseWhere.ownerId = userId
  return baseWhere
}
