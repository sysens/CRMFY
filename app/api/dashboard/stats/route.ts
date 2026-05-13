import { NextRequest, NextResponse } from "next/server"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { withSWRCache } from "@/lib/server/cache"
import { logger } from "@/lib/server/logger"
import {
  fetchDashboardStatsOptimized,
  DashboardFilters,
  DashboardStatsResponse,
} from "@/lib/server/services/dashboard"
import {
  buildDashboardSpanAttributes,
  runDashboardSpan,
} from "@/lib/server/services/dashboard/sentry-instrumentation"

const CACHE_FRESH_TTL = 60
const CACHE_STALE_TTL = 300
const inFlightDashboardStats = new Map<string, Promise<DashboardStatsResponse>>()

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

async function fetchDashboardStats(filters: DashboardFilters): Promise<DashboardStatsResponse> {
  return fetchDashboardStatsOptimized(filters)
}

async function fetchDashboardStatsWithInFlightDedup(
  cacheKey: string,
  filters: DashboardFilters
): Promise<DashboardStatsResponse> {
  const existing = inFlightDashboardStats.get(cacheKey)
  if (existing) return existing

  const promise = fetchDashboardStats(filters).finally(() => {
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
  const pipelineIdFilter = url.searchParams.get("pipelineId") || undefined
  const branchIdFilter = url.searchParams.get("branchId") || undefined
  const period = url.searchParams.get("period") || "last7days"
  const tzOffsetMinutesRaw = url.searchParams.get("tzOffsetMinutes")
  const tzOffsetMinutes = tzOffsetMinutesRaw ? Number(tzOffsetMinutesRaw) : 0
  const customStartDate = url.searchParams.get("startDate") || undefined
  const customEndDate = url.searchParams.get("endDate") || undefined

  if (Number.isNaN(tzOffsetMinutes)) {
    return NextResponse.json({ error: "Invalid tzOffsetMinutes" }, { status: 400 })
  }

  if (period === "custom") {
    if (!customStartDate || !customEndDate) {
      return NextResponse.json({ error: "custom period requires startDate and endDate" }, { status: 400 })
    }
    const startParsed = parseIsoDateOnly(customStartDate)
    const endParsed = parseIsoDateOnly(customEndDate)
    if (!startParsed || !endParsed) {
      return NextResponse.json({ error: "Invalid custom date range" }, { status: 400 })
    }
    if (startParsed > endParsed) {
      return NextResponse.json({ error: "startDate must be before endDate" }, { status: 400 })
    }
  }

  const workspaceId = auth.workspace.id
  // Dashboard is a per-user workspace landing page, not the restricted analytics module.
  // Limited roles are scoped below through canViewAllDeals=false instead of being blocked.
  const canViewAllDeals = auth.member.role === "admin"
    ? true
    : await hasPermissionForAuth(auth, "deals:view_all")
  const customDateKey = period === "custom" ? `${customStartDate}:${customEndDate}` : ""
  const cacheKey = `dashboard:stats:v8:${workspaceId}:${pipelineIdFilter || "all"}:${branchIdFilter || "all"}:${period}:${customDateKey}:${tzOffsetMinutes}:${canViewAllDeals ? "all" : auth.user.id}`

  const filters: DashboardFilters = {
    workspaceId,
    userId: auth.user.id,
    canViewAllDeals,
    pipelineIdFilter,
    branchIdFilter,
    period,
    tzOffsetMinutes,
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
        { freshTtl: CACHE_FRESH_TTL, staleTtl: CACHE_STALE_TTL, tags: [`workspace:${workspaceId}`] },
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
    return NextResponse.json({ error: "Failed to fetch dashboard stats" }, { status: 500 })
  }
})
