import { NextRequest, NextResponse } from "next/server"
import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"

export const dynamic = "force-dynamic"

const LEAD_STATUSES = [
  { id: "NEW", name: "Yangi", color: "#3b82f6" },
  { id: "CONTACTED", name: "Bog'lanildi", color: "#f59e0b" },
  { id: "QUALIFIED", name: "Saralandi", color: "#10b981" },
  { id: "JUNK", name: "Keraksiz", color: "#ef4444" },
]

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const leads = await prisma.lead.findMany({
    where: {
      workspaceId: auth.workspace.id,
      deletedAt: null,
    },
    include: {
      owner: true,
      leadSource: true,
      contact: true,
      tasks: {
        where: { isDone: false, dueAt: { lt: new Date() }, deletedAt: null },
        select: { id: true }
      }
    },
    orderBy: { createdAt: "desc" },
  })

  const mappedLeads = leads.map(l => ({
    ...l,
    overdueTaskCount: l.tasks.length
  }))

  return NextResponse.json({ statuses: LEAD_STATUSES, leads: mappedLeads })
}
