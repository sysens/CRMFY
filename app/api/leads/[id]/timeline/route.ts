import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { canAccessEntity, hasResourceActionForAuth } from "@/lib/server/permissions"
import { leadService } from "@/lib/server/services/lead.service"
import { prisma } from "@/lib/server/db"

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
  if (!(await canAccessEntity(auth, lead, "leads:view_all"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const url = new URL(req.url)
  const limit = Math.min(Number(url.searchParams.get("limit") ?? "100"), 200)

  const events = await prisma.timelineEvent.findMany({
    where: {
      workspaceId: auth.workspace.id,
      entityType: "lead",
      entityId: id,
    },
    orderBy: { createdAt: "desc" },
    take: limit,
  })

  return NextResponse.json({ events })
}
