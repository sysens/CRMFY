import { NextRequest, NextResponse } from "next/server"
import { getAuth } from "@/lib/server/auth"
import { escapeLikePattern } from "@/lib/server/contact-search"
import { prisma } from "@/lib/server/db"
import { forbidden, noWorkspace, unauthorized } from "@/lib/server/responses"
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

/**
 * "Barcha turlar" rejimida har bir jadvaldan ko'pi bilan page*limit qator olinadi va
 * birlashtiriladi. Juda chuqur sahifalarda (bu oyna chegarasidan keyin) foydalanuvchi
 * tur bo'yicha filtrlashi kerak — u rejimda SQL skip/take bilan cheksiz sahifalanadi.
 */
const ALL_TYPES_MAX_WINDOW = 2000

const TRASH_ORDER_BY = [{ deletedAt: "desc" as const }, { id: "desc" as const }]

function isTrashItemType(value: string): value is TrashItemType {
  return ALL_TRASH_ITEM_TYPES.includes(value as TrashItemType)
}

function containsInsensitive(search: string) {
  return { contains: escapeLikePattern(search), mode: "insensitive" as const }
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

/** Tur bo'yicha o'chirilgan yozuvlar soni (qidiruv filtri bilan). */
async function countTrashType(workspaceId: string, type: TrashItemType, search: string): Promise<number> {
  const base = { workspaceId, deletedAt: { not: null } }
  const q = search ? containsInsensitive(search) : null

  switch (type) {
    case "contact":
      return prisma.contact.count({
        where: { ...base, ...(q ? { OR: [{ name: q }, { email: q }, { phone: q }] } : {}) },
      })
    case "deal":
      return prisma.deal.count({ where: { ...base, ...(q ? { title: q } : {}) } })
    case "task":
      return prisma.task.count({ where: { ...base, ...(q ? { title: q } : {}) } })
    case "pipeline":
      return prisma.pipeline.count({ where: { ...base, ...(q ? { name: q } : {}) } })
    case "stage":
      return prisma.stage.count({ where: { ...base, ...(q ? { name: q } : {}) } })
    case "webform":
      return prisma.webform.count({ where: { ...base, ...(q ? { name: q } : {}) } })
    case "note":
      return prisma.note.count({ where: { ...base, ...(q ? { body: q } : {}) } })
    case "lead":
      return prisma.lead.count({
        where: { ...base, ...(q ? { OR: [{ name: q }, { title: q }] } : {}) },
      })
    default:
      throw new Error(`Unknown trash type: ${type as string}`)
  }
}

/** Tur bo'yicha o'chirilgan yozuvlar sahifasi — SQL darajasida skip/take. */
async function fetchTrashType(
  workspaceId: string,
  type: TrashItemType,
  search: string,
  skip: number,
  take: number
): Promise<TrashItem[]> {
  if (take <= 0) return []
  const base = { workspaceId, deletedAt: { not: null } }
  const q = search ? containsInsensitive(search) : null
  const page = { orderBy: TRASH_ORDER_BY, skip, take }

  switch (type) {
    case "contact":
      return mapTrashRows(
        await prisma.contact.findMany({
          where: { ...base, ...(q ? { OR: [{ name: q }, { email: q }, { phone: q }] } : {}) },
          ...page,
          select: { id: true, deletedAt: true, name: true, email: true, phone: true },
        }),
        "contact",
        (row) => row.name || row.email || row.phone || "Nomsiz kontakt"
      )
    case "deal":
      return mapTrashRows(
        await prisma.deal.findMany({
          where: { ...base, ...(q ? { title: q } : {}) },
          ...page,
          select: { id: true, deletedAt: true, title: true },
        }),
        "deal",
        (row) => row.title || "Nomsiz bitim"
      )
    case "task":
      return mapTrashRows(
        await prisma.task.findMany({
          where: { ...base, ...(q ? { title: q } : {}) },
          ...page,
          select: { id: true, deletedAt: true, title: true, type: true },
        }),
        "task",
        (row) => row.title || (row.type ? String(row.type) : "") || "Nomsiz vazifa"
      )
    case "pipeline":
      return mapTrashRows(
        await prisma.pipeline.findMany({
          where: { ...base, ...(q ? { name: q } : {}) },
          ...page,
          select: { id: true, deletedAt: true, name: true },
        }),
        "pipeline",
        (row) => row.name || "Nomsiz voronka"
      )
    case "stage":
      return mapTrashRows(
        await prisma.stage.findMany({
          where: { ...base, ...(q ? { name: q } : {}) },
          ...page,
          select: { id: true, deletedAt: true, name: true },
        }),
        "stage",
        (row) => row.name || "Nomsiz bosqich"
      )
    case "webform":
      return mapTrashRows(
        await prisma.webform.findMany({
          where: { ...base, ...(q ? { name: q } : {}) },
          ...page,
          select: { id: true, deletedAt: true, name: true },
        }),
        "webform",
        (row) => row.name || "Nomsiz veb-forma"
      )
    case "note":
      return mapTrashRows(
        await prisma.note.findMany({
          where: { ...base, ...(q ? { body: q } : {}) },
          ...page,
          select: { id: true, deletedAt: true, body: true },
        }),
        "note",
        (row) =>
          row.body ? `${row.body.substring(0, 50)}${row.body.length > 50 ? "..." : ""}` : "Bo'sh eslatma"
      )
    case "lead":
      return mapTrashRows(
        await prisma.lead.findMany({
          where: { ...base, ...(q ? { OR: [{ name: q }, { title: q }] } : {}) },
          ...page,
          select: { id: true, deletedAt: true, name: true, title: true },
        }),
        "lead",
        (row) => row.name || row.title || "Nomsiz lid"
      )
    default:
      throw new Error(`Unknown trash type: ${type as string}`)
  }
}

function compareByDeletedAtDesc(a: TrashItem, b: TrashItem): number {
  const diff = (b.deletedAt?.getTime() || 0) - (a.deletedAt?.getTime() || 0)
  if (diff !== 0) return diff
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0
}

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth) return unauthorized()

  try {
    requireRole(auth, Role.admin)
  } catch {
    return forbidden()
  }

  if (!auth.workspace) return noWorkspace()
  const url = new URL(req.url)
  const workspaceId = auth.workspace.id
  const search = (url.searchParams.get("q")?.trim() ?? "").slice(0, 200)
  const filterTypeParam = url.searchParams.get("type")?.trim() ?? "all"
  const filterType: TrashItemType | "all" = isTrashItemType(filterTypeParam) ? filterTypeParam : "all"
  const pageParam = Number(url.searchParams.get("page") ?? "1")
  const limitParam = Number(url.searchParams.get("limit") ?? "25")
  const page = Number.isFinite(pageParam) && pageParam > 0 ? Math.floor(pageParam) : 1
  const limit = Number.isFinite(limitParam)
    ? Math.min(Math.max(Math.floor(limitParam), 1), 100)
    : 25

  if (filterType !== "all") {
    // Bitta tur: to'liq SQL sahifalash (count + skip/take).
    const total = await countTrashType(workspaceId, filterType, search)
    const totalPages = Math.max(1, Math.ceil(total / limit))
    const safePage = Math.min(page, totalPages)
    const items = total > 0
      ? await fetchTrashType(workspaceId, filterType, search, (safePage - 1) * limit, limit)
      : []

    return NextResponse.json({
      items,
      total,
      page: safePage,
      limit,
      totalPages,
    })
  }

  // Barcha turlar: avval har bir jadval uchun count (umumiy son uchun), keyin har bir
  // jadvaldan faqat kerakli oyna (safePage * limit) olinadi va birlashtiriladi.
  const counts = await Promise.all(
    ALL_TRASH_ITEM_TYPES.map((type) => countTrashType(workspaceId, type, search))
  )
  const total = counts.reduce((sum, count) => sum + count, 0)
  const maxPages = Math.max(1, Math.floor(ALL_TYPES_MAX_WINDOW / limit))
  const realTotalPages = Math.max(1, Math.ceil(total / limit))
  const totalPages = Math.min(realTotalPages, maxPages)
  const safePage = Math.min(page, totalPages)
  const windowSize = safePage * limit

  const perType = await Promise.all(
    ALL_TRASH_ITEM_TYPES.map((type, index) =>
      counts[index] > 0
        ? fetchTrashType(workspaceId, type, search, 0, Math.min(windowSize, counts[index]))
        : Promise.resolve([] as TrashItem[])
    )
  )

  const start = (safePage - 1) * limit
  const items = perType.flat().sort(compareByDeletedAtDesc).slice(start, start + limit)

  return NextResponse.json({
    items,
    total,
    page: safePage,
    limit,
    totalPages,
    ...(realTotalPages > maxPages ? { truncated: true } : {}),
  })
}
