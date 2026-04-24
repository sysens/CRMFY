import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { canViewAnalyticsForAuth, hasPermissionForAuth } from "@/lib/server/permissions"
import { analyticsApiService } from "@/lib/server/services/analytics"

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth) return NextResponse.json({ error: "Avtorizatsiya talab qilinadi" }, { status: 401 })
  if (!auth.workspace) return NextResponse.json({ error: "Workspace topilmadi" }, { status: 400 })
  if (!auth.membership) return NextResponse.json({ error: "Ruxsat berilmagan" }, { status: 403 })
  if (!(await canViewAnalyticsForAuth(auth))) {
    return NextResponse.json({ error: "Sizda analitikani ko'rish huquqi yo'q" }, { status: 403 })
  }

  const workspaceId = auth.workspace.id
  const canViewAllDeals = await hasPermissionForAuth(auth, "deals:view_all")
  const canViewAllLeads = await hasPermissionForAuth(auth, "leads:view_all")

  const result = await analyticsApiService.getRoiDashboard({
    workspaceId,
    canViewAllDeals,
    canViewAllLeads,
    userId: auth.user.id,
  })

  return NextResponse.json(result)
}
