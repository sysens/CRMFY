import { TimelineEntityType } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params
  const deal = await prisma.deal.findUnique({
    where: { id, workspaceId: auth.workspace.id },
  })
  if (!deal) return NextResponse.json({ error: "Not found" }, { status: 404 })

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
