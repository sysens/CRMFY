import { TimelineEntityType } from "@/lib/shared/prisma-enums"
import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { canAccessEntity, hasResourceActionForAuth } from "@/lib/server/permissions"
import { dealService } from "@/lib/server/services"
import { dealManagementService } from "@/lib/server/services/deal-management.service"

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "deals", "view"))) {
    return NextResponse.json({ error: "Missing permission: deals:view" }, { status: 403 })
  }

  const { id } = await params
  const deal = await dealService.findById(id, auth.workspace.id)
  if (!deal) return NextResponse.json({ error: "Not found" }, { status: 404 })
  if (!(await canAccessEntity(auth, deal, "deals:view_all"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const timeline = await dealManagementService.getTimeline(auth.workspace.id, deal.id)

  return NextResponse.json({ timeline })
}
