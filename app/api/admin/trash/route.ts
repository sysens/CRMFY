import { NextRequest, NextResponse } from "next/server"
import { Role } from "@prisma/client"
import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { requireRole } from "@/lib/server/tenant"

export const dynamic = "force-dynamic"

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  
  try {
    requireRole(auth, Role.admin)
  } catch {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  if (!auth.workspace) return NextResponse.json({ error: "Workspace not found" }, { status: 400 })
  const workspaceId = auth.workspace.id

  // Fetch all soft-deleted items from different models
  const [contacts, deals, tasks, pipelines, stages, webforms, notes, leads] = await Promise.all([
    prisma.contact.findMany({ where: { workspaceId, deletedAt: { not: null } }, orderBy: { deletedAt: "desc" } }),
    prisma.deal.findMany({ where: { workspaceId, deletedAt: { not: null } }, orderBy: { deletedAt: "desc" } }),
    prisma.task.findMany({ where: { workspaceId, deletedAt: { not: null } }, orderBy: { deletedAt: "desc" } }),
    prisma.pipeline.findMany({ where: { workspaceId, deletedAt: { not: null } }, orderBy: { deletedAt: "desc" } }),
    prisma.stage.findMany({ where: { workspaceId, deletedAt: { not: null } }, orderBy: { deletedAt: "desc" } }),
    prisma.webform.findMany({ where: { workspaceId, deletedAt: { not: null } }, orderBy: { deletedAt: "desc" } }),
    prisma.note.findMany({ where: { workspaceId, deletedAt: { not: null } }, orderBy: { deletedAt: "desc" } }),
    prisma.lead.findMany({ where: { workspaceId, deletedAt: { not: null } }, orderBy: { deletedAt: "desc" } }),
  ])

  const items = [
    ...contacts.map(i => ({ id: i.id, deletedAt: i.deletedAt, type: "contact", displayName: i.name || i.email || i.phone || "Nomsiz kontakt" })),
    ...deals.map(i => ({ id: i.id, deletedAt: i.deletedAt, type: "deal", displayName: i.title || "Nomsiz bitim" })),
    ...tasks.map(i => ({ id: i.id, deletedAt: i.deletedAt, type: "task", displayName: i.title || String(i.type) || "Nomsiz vazifa" })),
    ...pipelines.map(i => ({ id: i.id, deletedAt: i.deletedAt, type: "pipeline", displayName: i.name || "Nomsiz voronka" })),
    ...stages.map(i => ({ id: i.id, deletedAt: i.deletedAt, type: "stage", displayName: i.name || "Nomsiz bosqich" })),
    ...webforms.map(i => ({ id: i.id, deletedAt: i.deletedAt, type: "webform", displayName: i.name || "Nomsiz veb-forma" })),
    ...notes.map(i => ({ id: i.id, deletedAt: i.deletedAt, type: "note", displayName: i.body ? (i.body.substring(0, 50) + (i.body.length > 50 ? "..." : "")) : "Bo'sh eslatma" })),
    ...leads.map(i => ({ id: i.id, deletedAt: i.deletedAt, type: "lead", displayName: i.name || "Nomsiz lid" })),
  ].sort((a, b) => (b.deletedAt?.getTime() || 0) - (a.deletedAt?.getTime() || 0))

  return NextResponse.json({ items })
}
