/**
 * Analytics API Route
 * 
 * GET - Get complete analytics for a workspace (funnel, efficiency, forecast)
 */

import { NextRequest } from "next/server"
import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { analyticsService } from "@/lib/server/services"
import { jsonSuccess } from "@/lib/server/responses"

export const GET = withAuth(async (_req: NextRequest, auth: AuthenticatedContext) => {
  const analytics = await analyticsService.getAnalytics(auth.workspace.id)
  return jsonSuccess(analytics)
})
