import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { canViewAnalyticsForAuth, hasPermissionForAuth } from "@/lib/server/permissions"
import { analyticsApiService } from "@/lib/server/services/analytics"
import { parseAnalyticsDateRange } from "@/lib/server/services/analytics/analytics-range"
import { getWorkspaceTimeZone } from "@/lib/server/services/analytics/workspace-time-zone"

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth) return NextResponse.json({ error: "Avtorizatsiya talab qilinadi" }, { status: 401 })
  if (!auth.workspace) return NextResponse.json({ error: "Workspace topilmadi" }, { status: 400 })
  if (!auth.membership) return NextResponse.json({ error: "Ruxsat berilmagan" }, { status: 403 })
  if (!(await canViewAnalyticsForAuth(auth))) {
    return NextResponse.json({ error: "Sizda analitikani ko'rish huquqi yo'q" }, { status: 403 })
  }

  const workspaceId = auth.workspace.id
  const searchParams = new URL(req.url).searchParams
  const timeZone = await getWorkspaceTimeZone(workspaceId)
  const dateRange = parseAnalyticsDateRange({
    from: searchParams.get("from"),
    to: searchParams.get("to"),
    timeZone,
  })
  if (!dateRange.ok) {
    return NextResponse.json({ error: dateRange.error, code: "BAD_REQUEST" }, { status: 400 })
  }

  const [canViewAllDeals, canViewAllLeads] = await Promise.all([
    hasPermissionForAuth(auth, "deals:view_all"),
    hasPermissionForAuth(auth, "leads:view_all"),
  ])

  const result = await analyticsApiService.getRoiDashboard({
    workspaceId,
    canViewAllDeals,
    canViewAllLeads,
    userId: auth.user.id,
    timeZone,
    from: dateRange.range.from,
    to: dateRange.range.to,
  })

  return NextResponse.json(result)
}
