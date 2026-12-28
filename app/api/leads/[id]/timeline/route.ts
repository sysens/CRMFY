import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { canAccessLead } from "@/lib/server/services/lead-access"
import { leadService } from "@/lib/server/services/lead.service"
import { leadManagementService } from "@/lib/server/services/lead-management.service"

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "leads", "view"))) {
    return NextResponse.json({ error: "Missing permission: leads:view" }, { status: 403 })
  }

  const { id } = await params
  const lead = await leadService.findById(id, auth.workspace.id)
  if (!lead) return NextResponse.json({ error: "Not found" }, { status: 404 })
  if (!(await canAccessLead(auth, lead, "leads:view_all"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const url = new URL(req.url)
  const limitRaw = Number(url.searchParams.get("limit") ?? "100")
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(Math.trunc(limitRaw), 200) : 100

  const events = await leadManagementService.getTimeline(auth.workspace.id, id, limit)

  return NextResponse.json({ events })
}
