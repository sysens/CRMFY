import { TimelineEntityType } from "@/lib/shared/prisma-enums"
import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { canAccessEntity, hasResourceActionForAuth } from "@/lib/server/permissions"

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "deals", "view"))) {
    return NextResponse.json({ error: "Missing permission: deals:view" }, { status: 403 })
  }

  const { id } = await params
  const deal = await prisma.deal.findUnique({
    where: { id, workspaceId: auth.workspace.id },
  })
  if (!deal) return NextResponse.json({ error: "Not found" }, { status: 404 })
  if (!(await canAccessEntity(auth, deal, "deals:view_all"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const timeline = await prisma.timelineEvent.findMany({
    where: {
      workspaceId: auth.workspace.id,
      entityType: TimelineEntityType.deal,
      entityId: deal.id,
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  })

  return NextResponse.json({ timeline })
}
