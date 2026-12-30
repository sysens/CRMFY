/**
 * Dashboard xodimlar ish vaqti heatmap'i (yil bo'yicha).
 *
 * Avval har bir /api/dashboard/stats javobiga (xodimlar × 365 kun) qo'shilardi;
 * endi widget ko'rinayotganda alohida, o'z keshi bilan yuklanadi.
 * Boshqa xodimlarning davomati faqat workspace:manage huquqi bilan ko'rinadi.
 */

import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { getDashboardCacheVersion, withSWRCache } from "@/lib/server/cache"
import { badRequest, jsonSuccess } from "@/lib/server/responses"
import { resolveDashboardAccess, scopeKey } from "@/lib/server/services/dashboard/access"
import { fetchEmployeePresenceHeatmap } from "@/lib/server/services/dashboard/presence-heatmap"
import { getWorkspaceTimeZone } from "@/lib/server/services/analytics/workspace-time-zone"

export const dynamic = "force-dynamic"

const CACHE_FRESH_TTL = 120
const CACHE_STALE_TTL = 600

const querySchema = z.object({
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
    // Qo'shilgan yoki olib tashlangan xodim ro'yxatda darhol aks etadi
    getDashboardCacheVersion(workspaceId),
  ])
  const branchIdFilter = parsed.data.branchId

  const cacheKey = [
    "dashboard:presence-heatmap:v1",
    workspaceId,
    cacheVersion,
    branchIdFilter || "all",
    timeZone,
    `p=${scopeKey(access.canManageWorkspace, auth.user.id)}`,
  ].join(":")

  const result = await withSWRCache(cacheKey, { freshTtl: CACHE_FRESH_TTL, staleTtl: CACHE_STALE_TTL }, () =>
    fetchEmployeePresenceHeatmap(
      {
        workspaceId,
        userId: auth.user.id,
        branchIdFilter,
        canViewAllEmployees: access.canManageWorkspace,
        timeZone,
      },
      new Date()
    )
  )

  return jsonSuccess(result)
})
