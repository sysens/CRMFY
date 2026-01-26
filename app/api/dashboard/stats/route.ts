import { NextRequest, NextResponse } from "next/server"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { hasPermission } from "@/lib/server/permissions"
import { withSWRCache } from "@/lib/server/cache"
import { logger } from "@/lib/server/logger"
import { checkApiRateLimit, getIP } from "@/lib/server/rate-limit"
import {
  fetchPipelineStats,
  fetchTaskStats,
  fetchManagerStats,
  fetchLeadSourceStats,
  fetchBranchStats,
  fetchTrendStats,
  DashboardFilters,
  DashboardStatsResponse,
} from "@/lib/server/services/dashboard"

const CACHE_FRESH_TTL = 60
const CACHE_STALE_TTL = 300

async function fetchDashboardStats(filters: DashboardFilters): Promise<DashboardStatsResponse> {
  const [pipelineData, tasks, managers, leadSources, branchData, trendData] = await Promise.all([
    fetchPipelineStats(filters),
    fetchTaskStats(filters),
    fetchManagerStats(filters),
    fetchLeadSourceStats(filters),
    fetchBranchStats(filters),
    fetchTrendStats(filters),
  ])

  return {
    pipelines: pipelineData.pipelines,
    allPipelines: pipelineData.allPipelines,
    allBranches: branchData.allBranches,
    tasks,
    managers,
    leadSources,
    forecast: trendData.forecast,
    branches: branchData.branches,
    priorityStats: trendData.priorityStats,
    errorStats: trendData.errorStats,
    wonValueCents: trendData.wonValueCents,
    wonValueTrend: trendData.wonValueTrend,
    totalOpenValueCents: trendData.totalOpenValueCents,
    totalOpenCount: trendData.totalOpenCount,
    totalOpenCountTrend: trendData.totalOpenCountTrend,
    winRate: trendData.winRate,
    unsortedCount: trendData.unsortedCount,
    avgDealDurationDays: trendData.avgDealDurationDays,
    targetStats: trendData.targetStats,
    topDeals: trendData.topDeals,
    recentActivities: trendData.recentActivities,
  }
}

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const ip = getIP(req)
  const rl = await checkApiRateLimit(`api:${ip}`)
  if (!rl.allowed) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": String(rl.retryAfter || 60) } })
  }

  const url = new URL(req.url)
  const pipelineIdFilter = url.searchParams.get("pipelineId") || undefined
  const branchIdFilter = url.searchParams.get("branchId") || undefined
  const period = url.searchParams.get("period") || "all"
  const tzOffsetMinutesRaw = url.searchParams.get("tzOffsetMinutes")
  const tzOffsetMinutes = tzOffsetMinutesRaw ? Number(tzOffsetMinutesRaw) : 0
  const customStartDate = url.searchParams.get("startDate") || undefined
  const customEndDate = url.searchParams.get("endDate") || undefined

  if (Number.isNaN(tzOffsetMinutes)) {
    return NextResponse.json({ error: "Invalid tzOffsetMinutes" }, { status: 400 })
  }

  if (period === "custom" && customStartDate && customEndDate) {
    const startParsed = new Date(customStartDate)
    const endParsed = new Date(customEndDate)
    if (startParsed > endParsed) {
      return NextResponse.json({ error: "startDate must be before endDate" }, { status: 400 })
    }
  }

  const workspaceId = auth.workspace.id
  const canViewAllDeals = auth.membership ? hasPermission(auth.membership.role, "deals:view_all") : false
  const customDateKey = period === "custom" ? `${customStartDate}:${customEndDate}` : ""
  const cacheKey = `dashboard:stats:v5:${workspaceId}:${pipelineIdFilter || "all"}:${branchIdFilter || "all"}:${period}:${customDateKey}:${tzOffsetMinutes}:${canViewAllDeals ? "all" : auth.user.id}`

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
    const response = await withSWRCache(
      cacheKey, 
      { freshTtl: CACHE_FRESH_TTL, staleTtl: CACHE_STALE_TTL, tags: [`workspace:${workspaceId}`] },
      () => fetchDashboardStats(filters)
    )
    return NextResponse.json(response)
  } catch (error) {
    logger.error({ err: error, workspaceId }, "Dashboard stats fetch failed")
    return NextResponse.json({ error: "Failed to fetch dashboard stats" }, { status: 500 })
  }
})
