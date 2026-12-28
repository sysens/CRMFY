/**
 * Call Analytics API
 * GET – incoming/outgoing/missed, duration and employee breakdown
 */
import { NextRequest } from "next/server"
import { z } from "zod"

import { resolveAnalyticsScope } from "../_scope"
import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { canViewAnalyticsForAuth, hasPermissionForAuth } from "@/lib/server/permissions"
import { badRequest, forbidden, jsonSuccess } from "@/lib/server/responses"
import { analyticsApiService } from "@/lib/server/services/analytics"
import { parseAnalyticsDateRange } from "@/lib/server/services/analytics/analytics-range"
import { getWorkspaceTimeZone } from "@/lib/server/services/analytics/workspace-time-zone"

export const dynamic = "force-dynamic"

const querySchema = z.object({
  from: z.string().max(64).optional(),
  to: z.string().max(64).optional(),
  userId: z.string().max(128).optional(),
  departmentId: z.string().max(128).optional(),
  orgUnitId: z.string().max(128).optional(),
})

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await canViewAnalyticsForAuth(auth))) {
    return forbidden("Analitikani ko'rish huquqi yo'q")
  }

  const url = new URL(req.url)
  const parsed = querySchema.safeParse(Object.fromEntries(url.searchParams))
  if (!parsed.success) {
    return badRequest("So'rov parametrlari noto'g'ri", parsed.error.flatten())
  }

  const workspaceId = auth.workspace.id
  const dateRange = parseAnalyticsDateRange({
    from: parsed.data.from,
    to: parsed.data.to,
    timeZone: await getWorkspaceTimeZone(workspaceId),
  })
  if (!dateRange.ok) {
    return badRequest(dateRange.error)
  }

  const canViewAllInbox =
    auth.user.isAdmin ||
    auth.member.role === "admin" ||
    await hasPermissionForAuth(auth, "inbox:view_all")

  if (
    parsed.data.userId &&
    !canViewAllInbox &&
    parsed.data.userId !== auth.user.id
  ) {
    return forbidden("Faqat o'zingizga biriktirilgan xodim bo'yicha filter qila olasiz")
  }

  const resolvedScope = await resolveAnalyticsScope({
    auth,
    requestedDepartmentId: parsed.data.departmentId,
    requestedOrgUnitId: parsed.data.orgUnitId,
    canViewAllScope: canViewAllInbox,
  })

  if (resolvedScope.failure) {
    return resolvedScope.failure.status === 403
      ? forbidden(resolvedScope.failure.error)
      : badRequest(resolvedScope.failure.error)
  }

  const result = await analyticsApiService.getCallAnalytics({
    workspaceId,
    from: dateRange.range.from,
    to: dateRange.range.to,
    userId: parsed.data.userId ?? (!canViewAllInbox ? auth.user.id : undefined),
    departmentId: resolvedScope.value.departmentId,
    orgUnitId: resolvedScope.value.orgUnitId,
    includeLegacyUnscoped: resolvedScope.value.includeLegacyUnscoped,
  })

  return jsonSuccess(result)
})
