/**
 * Sales Funnel API
 * GET – stage distribution for funnel visualization
 */
import { NextRequest } from "next/server"
import { z } from "zod"

import { resolveAnalyticsScope } from "../_scope"
import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { canViewAnalyticsForAuth, hasPermissionForAuth } from "@/lib/server/permissions"
import { badRequest, forbidden, jsonSuccess } from "@/lib/server/responses"
import { analyticsApiService } from "@/lib/server/services/analytics"

export const dynamic = "force-dynamic"

const querySchema = z.object({
  pipelineId: z.string().max(128).optional(),
  period: z.enum(["7d", "30d", "90d", "365d", "all"]).default("30d"),
  departmentId: z.string().max(128).optional(),
  orgUnitId: z.string().max(128).optional(),
})

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await canViewAnalyticsForAuth(auth))) {
    return forbidden("Ruxsat yo'q")
  }

  const url = new URL(req.url)
  const parsed = querySchema.safeParse(Object.fromEntries(url.searchParams))
  if (!parsed.success) {
    return badRequest("So'rov parametrlari noto'g'ri", parsed.error.flatten())
  }

  const workspaceId = auth.workspace.id
  const canViewAllDeals =
    auth.user.isAdmin ||
    auth.member.role === "admin" ||
    await hasPermissionForAuth(auth, "deals:view_all")
  const resolvedScope = await resolveAnalyticsScope({
    auth,
    requestedDepartmentId: parsed.data.departmentId,
    requestedOrgUnitId: parsed.data.orgUnitId,
    canViewAllScope: canViewAllDeals,
  })

  if (resolvedScope.failure) {
    return resolvedScope.failure.status === 403
      ? forbidden(resolvedScope.failure.error)
      : badRequest(resolvedScope.failure.error)
  }

  const result = await analyticsApiService.getFunnelAnalytics({
    workspaceId,
    pipelineId: parsed.data.pipelineId,
    period: parsed.data.period,
    departmentId: resolvedScope.value.departmentId,
    orgUnitId: resolvedScope.value.orgUnitId,
    includeLegacyUnscoped: resolvedScope.value.includeLegacyUnscoped,
    canViewAllDeals,
    userId: auth.user.id,
  })

  return jsonSuccess(result)
})
