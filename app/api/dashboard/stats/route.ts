import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { getDashboardCacheVersion, withSWRCache } from "@/lib/server/cache"
import { logger } from "@/lib/server/logger"
import {
  fetchDashboardStatsOptimized,
  DashboardFilters,
  DashboardStatsResponse,
} from "@/lib/server/services/dashboard"
import { resolveDashboardAccess, scopeKey } from "@/lib/server/services/dashboard/access"
import {
  buildDashboardSpanAttributes,
  runDashboardSpan,
} from "@/lib/server/services/dashboard/sentry-instrumentation"
import {
  getWorkspaceDefaultCurrency,
  getWorkspaceTimeZone,
} from "@/lib/server/services/analytics/workspace-time-zone"

const CACHE_FRESH_TTL = 60
const CACHE_STALE_TTL = 300
const inFlightDashboardStats = new Map<string, Promise<DashboardStatsResponse>>()

const DASHBOARD_PERIODS = [
  "today",
  "yesterday",
  "last7days",
  "thisMonth",
  "lastMonth",
  "thisYear",
  "custom",
  "all",
] as const

const MAX_TZ_OFFSET_MINUTES = 14 * 60

const querySchema = z.object({
  pipelineId: z.string().trim().min(1).max(64).optional(),
  branchId: z.string().trim().min(1).max(64).optional(),
  period: z.enum(DASHBOARD_PERIODS).default("last7days"),
  // Eskirgan: kun chegaralari endi workspace timezone'ida hisoblanadi; faqat validatsiya qilinadi
  tzOffsetMinutes: z.coerce.number().int().min(-MAX_TZ_OFFSET_MINUTES).max(MAX_TZ_OFFSET_MINUTES).optional(),
  startDate: z.string().trim().optional(),
  endDate: z.string().trim().optional(),
})

function parseIsoDateOnly(value: string): Date | null {
  const trimmed = value.trim()
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed)
  if (!match) return null

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null
  if (month < 1 || month > 12 || day < 1 || day > 31) return null

  const utc = new Date(Date.UTC(year, month - 1, day))
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    return null
  }

  return utc
}

async function fetchDashboardStatsWithInFlightDedup(
  cacheKey: string,
  filters: DashboardFilters
): Promise<DashboardStatsResponse> {
  const existing = inFlightDashboardStats.get(cacheKey)
  if (existing) return existing

  const promise = fetchDashboardStatsOptimized(filters).finally(() => {
    const current = inFlightDashboardStats.get(cacheKey)
    if (current === promise) {
      inFlightDashboardStats.delete(cacheKey)
    }
  })

  inFlightDashboardStats.set(cacheKey, promise)
  return promise
}

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const url = new URL(req.url)
  const rawQuery = Object.fromEntries(
    Array.from(url.searchParams.entries()).filter(([, value]) => value !== "")
  )
  const parsed = querySchema.safeParse(rawQuery)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Noto'g'ri so'rov parametrlari", issues: parsed.error.flatten() },
      { status: 400 }
    )
  }

  const {
    pipelineId: pipelineIdFilter,
    branchId: branchIdFilter,
    period,
    tzOffsetMinutes,
    startDate: customStartDate,
    endDate: customEndDate,
  } = parsed.data

  if (period === "custom") {
    if (!customStartDate || !customEndDate) {
      return NextResponse.json({ error: "Erkin davr uchun startDate va endDate majburiy" }, { status: 400 })
    }
    const startParsed = parseIsoDateOnly(customStartDate)
    const endParsed = parseIsoDateOnly(customEndDate)
    if (!startParsed || !endParsed) {
      return NextResponse.json({ error: "Noto'g'ri sana oralig'i" }, { status: 400 })
    }
    if (startParsed > endParsed) {
      return NextResponse.json({ error: "startDate endDate'dan oldin bo'lishi kerak" }, { status: 400 })
    }
  }

  const workspaceId = auth.workspace.id
  // Dashboard is a per-user workspace landing page, not the restricted analytics module.
  // Limited roles are scoped below (deals/tasks separately) instead of being blocked.
  const [access, timeZone, currency, cacheVersion] = await Promise.all([
    resolveDashboardAccess(auth),
    getWorkspaceTimeZone(workspaceId),
    getWorkspaceDefaultCurrency(workspaceId),
    getDashboardCacheVersion(workspaceId),
  ])
  const customDateKey = period === "custom" ? `${customStartDate}:${customEndDate}` : ""
  const cacheKey = [
    "dashboard:stats:v11",
    workspaceId,
    cacheVersion,
    pipelineIdFilter || "all",
    branchIdFilter || "all",
    period,
    customDateKey,
    timeZone,
    currency,
    `d=${scopeKey(access.canViewAllDeals, auth.user.id)}`,
    `t=${scopeKey(access.canViewAllTasks, auth.user.id)}`,
  ].join(":")

  const filters: DashboardFilters = {
    workspaceId,
    userId: auth.user.id,
    canViewAllDeals: access.canViewAllDeals,
    canViewAllTasks: access.canViewAllTasks,
    pipelineIdFilter,
    branchIdFilter,
    period,
    tzOffsetMinutes: tzOffsetMinutes ?? 0,
    timeZone,
    currency,
    customStartDate,
    customEndDate,
  }

  try {
    const sentryAttributes = buildDashboardSpanAttributes(filters)
    const response = await runDashboardSpan(
      "dashboard.stats.request",
      sentryAttributes,
      () => withSWRCache(
        cacheKey,
        { freshTtl: CACHE_FRESH_TTL, staleTtl: CACHE_STALE_TTL },
        () => runDashboardSpan(
          "dashboard.stats.compute_or_inflight",
          sentryAttributes,
          () => fetchDashboardStatsWithInFlightDedup(cacheKey, filters)
        )
      )
    )
    return NextResponse.json(response)
  } catch (error) {
    logger.error({ err: error, workspaceId }, "Dashboard stats fetch failed")
    return NextResponse.json({ error: "Dashboard statistikasini yuklab bo'lmadi" }, { status: 500 })
  }
})
