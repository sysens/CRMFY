/**
 * Sales Overview API
 * GET – Total sales, growth trends, top sellers leaderboard, pipeline breakdown
 */
import { NextRequest } from "next/server"
import { z } from "zod"
import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { canViewAnalyticsForAuth, hasPermissionForAuth } from "@/lib/server/permissions"
import { forbidden, jsonSuccess, badRequest } from "@/lib/server/responses"
import { analyticsApiService } from "@/lib/server/services/analytics"

export const dynamic = "force-dynamic"

const querySchema = z.object({ period: z.enum(["7d", "30d", "90d", "365d"]).default("30d") })

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await canViewAnalyticsForAuth(auth))) return forbidden("Ruxsat yo'q")

  const url = new URL(req.url)
  const parsed = querySchema.safeParse(Object.fromEntries(url.searchParams))
  if (!parsed.success) return badRequest("So'rov parametrlari noto'g'ri", parsed.error.flatten())

  const { period } = parsed.data
  const workspaceId = auth.workspace.id
  const canViewAll = await hasPermissionForAuth(auth, "deals:view_all")
  const result = await analyticsApiService.getSalesOverview({
    workspaceId,
    period,
    canViewAllDeals: canViewAll,
    userId: auth.user.id,
  })

  return jsonSuccess(result)
})
