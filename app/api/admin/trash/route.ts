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
  const url = new URL(req.url)
  const workspaceId = auth.workspace.id
  const search = url.searchParams.get("q")?.trim().toLocaleLowerCase() ?? ""
  const filterType = url.searchParams.get("type")?.trim() ?? "all"
  const pageParam = Number(url.searchParams.get("page") ?? "1")
  const limitParam = Number(url.searchParams.get("limit") ?? "25")
  const page = Number.isFinite(pageParam) && pageParam > 0 ? Math.floor(pageParam) : 1
  const limit = Number.isFinite(limitParam)
    ? Math.min(Math.max(Math.floor(limitParam), 1), 100)
    : 25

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
  ]
    .filter((item) => {
      const matchesType = filterType === "all" || item.type === filterType
      const matchesSearch =
        search.length === 0 || item.displayName.toLocaleLowerCase().includes(search)
      return matchesType && matchesSearch
    })
    .sort((a, b) => (b.deletedAt?.getTime() || 0) - (a.deletedAt?.getTime() || 0))

  const total = items.length
  const totalPages = Math.max(1, Math.ceil(total / limit))
  const safePage = Math.min(page, totalPages)
  const start = (safePage - 1) * limit

  return NextResponse.json({
    items: items.slice(start, start + limit),
    total,
    page: safePage,
    limit,
    totalPages,
  })
}
