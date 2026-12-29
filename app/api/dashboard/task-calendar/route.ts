/**
 * Dashboard vazifalar kalendari — faqat so'ralgan oy (workspace timezone'ida).
 * GET ?year=2026&month=0..11 [&branchId=...]
 */

import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { getDashboardCacheVersion, withSWRCache } from "@/lib/server/cache"
import { badRequest, jsonSuccess } from "@/lib/server/responses"
import { resolveDashboardAccess, scopeKey } from "@/lib/server/services/dashboard/access"
import { fetchTaskCalendarMonth } from "@/lib/server/services/dashboard/task-calendar"
import { getZonedParts } from "@/lib/server/services/analytics/time-zone"
import { getWorkspaceTimeZone } from "@/lib/server/services/analytics/workspace-time-zone"

export const dynamic = "force-dynamic"

const querySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  month: z.coerce.number().int().min(0).max(11).optional(),
  branchId: z.string().trim().min(1).max(64).optional(),
})

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const url = new URL(req.url)
  const rawQuery = Object.fromEntries(
    Array.from(url.searchParams.entries()).filter(([, value]) => value !== "")
  )
  const parsed = querySchema.safeParse(rawQuery)
  if (!parsed.success) {
    return badRequest("Noto'g'ri so'rov parametrlari", parsed.error.flatten())
  }

  const workspaceId = auth.workspace.id
  const [access, timeZone, cacheVersion] = await Promise.all([
    resolveDashboardAccess(auth),
    getWorkspaceTimeZone(workspaceId),
    getDashboardCacheVersion(workspaceId),
  ])
  const nowParts = getZonedParts(new Date(), timeZone)
  const year = parsed.data.year ?? nowParts.year
  const monthIndex = parsed.data.month ?? nowParts.month - 1
  const branchIdFilter = parsed.data.branchId

  const cacheKey = [
    "dashboard:task-calendar:v1",
    workspaceId,
    cacheVersion,
    year,
    monthIndex,
    branchIdFilter || "all",
    timeZone,
    `t=${scopeKey(access.canViewAllTasks, auth.user.id)}`,
  ].join(":")

  const result = await withSWRCache(cacheKey, { freshTtl: 60, staleTtl: 300 }, () =>
    fetchTaskCalendarMonth({
      workspaceId,
      userId: auth.user.id,
      branchIdFilter,
      canViewAllTasks: access.canViewAllTasks,
      timeZone,
      year,
      monthIndex,
    })
  )

  return jsonSuccess(result)
})
