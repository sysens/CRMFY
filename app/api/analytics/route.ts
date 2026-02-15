/**
 * Analytics API Route
 * 
 * GET - Get complete analytics for a workspace (funnel, efficiency, forecast)
 */

import { NextRequest } from "next/server"
import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { analyticsService } from "@/lib/server/services"
import { forbidden, jsonSuccess } from "@/lib/server/responses"

export const GET = withAuth(async (_req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "analytics", "view"))) {
    return forbidden("Missing permission: analytics:view")
  }

  const canViewAllDeals = await hasPermissionForAuth(auth, "deals:view_all")
  const analytics = await analyticsService.getAnalytics(auth.workspace.id, {
    canViewAllDeals,
    userId: auth.user.id,
  })
  return jsonSuccess(analytics)
})
