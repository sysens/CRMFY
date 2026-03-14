import { NextRequest, NextResponse } from "next/server"
import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { requireRole } from "@/lib/server/tenant"
import { Role } from "@/lib/shared/workspace-role"

export const dynamic = "force-dynamic"

type TrashItemType =
  | "contact"
  | "deal"
  | "task"
  | "pipeline"
  | "stage"
  | "webform"
  | "note"
  | "lead"

interface TrashItem {
  id: string
  deletedAt: Date | null
  type: TrashItemType
  displayName: string
}

interface ContactTrashRow {
  id: string
  deletedAt: Date | null
  name: string | null
  email: string | null
  phone: string | null
}

interface DealTrashRow {
  id: string
  deletedAt: Date | null
  title: string | null
}

interface TaskTrashRow {
  id: string
  deletedAt: Date | null
  title: string | null
  type: string | null
}

interface NamedTrashRow {
  id: string
  deletedAt: Date | null
  name: string | null
}

interface NoteTrashRow {
  id: string
  deletedAt: Date | null
  body: string | null
}

const ALL_TRASH_ITEM_TYPES: readonly TrashItemType[] = [
  "contact",
  "deal",
  "task",
  "pipeline",
  "stage",
  "webform",
  "note",
  "lead",
]

function resolveTrashTypes(filterType: string): TrashItemType[] {
  if (filterType === "all") {
    return [...ALL_TRASH_ITEM_TYPES]
  }

  return ALL_TRASH_ITEM_TYPES.includes(filterType as TrashItemType)
    ? [filterType as TrashItemType]
    : [...ALL_TRASH_ITEM_TYPES]
}

function normalizeTrashSearchValue(value: string): string {
  return value.trim().toLocaleLowerCase()
}

function mapTrashRows<T extends { id: string; deletedAt: Date | null }>(
  rows: T[],
  type: TrashItemType,
  getDisplayName: (row: T) => string
): TrashItem[] {
  return rows.map((row: T) => ({
    id: row.id,
    deletedAt: row.deletedAt,
    type,
    displayName: getDisplayName(row),
  }))
}

async function fetchDeletedTrashItems(
  workspaceId: string,
  requestedTypes: TrashItemType[]
): Promise<TrashItem[]> {
  const jobs: Array<Promise<TrashItem[]>> = []

  if (requestedTypes.includes("contact")) {
    jobs.push(
      prisma.contact.findMany({
        where: { workspaceId, deletedAt: { not: null } },
        orderBy: { deletedAt: "desc" },
        select: {
          id: true,
          deletedAt: true,
          name: true,
          email: true,
          phone: true,
        },
      }).then((rows: ContactTrashRow[]) =>
        mapTrashRows(rows, "contact", (row) => row.name || row.email || row.phone || "Nomsiz kontakt")
      )
    )
  }

  if (requestedTypes.includes("deal")) {
    jobs.push(
      prisma.deal.findMany({
        where: { workspaceId, deletedAt: { not: null } },
        orderBy: { deletedAt: "desc" },
        select: {
          id: true,
          deletedAt: true,
          title: true,
        },
      }).then((rows: DealTrashRow[]) =>
        mapTrashRows(rows, "deal", (row) => row.title || "Nomsiz bitim")
      )
    )
  }

  if (requestedTypes.includes("task")) {
    jobs.push(
      prisma.task.findMany({
        where: { workspaceId, deletedAt: { not: null } },
        orderBy: { deletedAt: "desc" },
        select: {
          id: true,
          deletedAt: true,
          title: true,
          type: true,
        },
      }).then((rows: TaskTrashRow[]) =>
        mapTrashRows(rows, "task", (row) => row.title || String(row.type) || "Nomsiz vazifa")
      )
    )
  }

  if (requestedTypes.includes("pipeline")) {
    jobs.push(
      prisma.pipeline.findMany({
        where: { workspaceId, deletedAt: { not: null } },
        orderBy: { deletedAt: "desc" },
        select: {
          id: true,
          deletedAt: true,
          name: true,
        },
      }).then((rows: NamedTrashRow[]) =>
        mapTrashRows(rows, "pipeline", (row) => row.name || "Nomsiz voronka")
      )
    )
  }

  if (requestedTypes.includes("stage")) {
    jobs.push(
      prisma.stage.findMany({
        where: { workspaceId, deletedAt: { not: null } },
        orderBy: { deletedAt: "desc" },
        select: {
          id: true,
          deletedAt: true,
          name: true,
        },
      }).then((rows: NamedTrashRow[]) =>
        mapTrashRows(rows, "stage", (row) => row.name || "Nomsiz bosqich")
      )
    )
  }

  if (requestedTypes.includes("webform")) {
    jobs.push(
      prisma.webform.findMany({
        where: { workspaceId, deletedAt: { not: null } },
        orderBy: { deletedAt: "desc" },
        select: {
          id: true,
          deletedAt: true,
          name: true,
        },
      }).then((rows: NamedTrashRow[]) =>
        mapTrashRows(rows, "webform", (row) => row.name || "Nomsiz veb-forma")
      )
    )
  }

  if (requestedTypes.includes("note")) {
    jobs.push(
      prisma.note.findMany({
        where: { workspaceId, deletedAt: { not: null } },
        orderBy: { deletedAt: "desc" },
        select: {
          id: true,
          deletedAt: true,
          body: true,
        },
      }).then((rows: NoteTrashRow[]) =>
        mapTrashRows(rows, "note", (row) =>
          row.body ? `${row.body.substring(0, 50)}${row.body.length > 50 ? "..." : ""}` : "Bo'sh eslatma"
        )
      )
    )
  }

  if (requestedTypes.includes("lead")) {
    jobs.push(
      prisma.lead.findMany({
        where: { workspaceId, deletedAt: { not: null } },
        orderBy: { deletedAt: "desc" },
        select: {
          id: true,
          deletedAt: true,
          name: true,
        },
      }).then((rows: NamedTrashRow[]) =>
        mapTrashRows(rows, "lead", (row) => row.name || "Nomsiz lid")
      )
    )
  }

  const results = await Promise.all(jobs)
  return results.flat()
}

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

  const items = (await fetchDeletedTrashItems(workspaceId, resolveTrashTypes(filterType)))
    .filter((item: TrashItem) => {
      const matchesType = filterType === "all" || item.type === filterType
      const matchesSearch =
        search.length === 0 || item.displayName.toLocaleLowerCase().includes(normalizeTrashSearchValue(search))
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
