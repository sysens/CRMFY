import { Prisma } from "@prisma/client"
import type { InputJsonValue } from "@prisma/client/runtime/client"
import type { CustomFieldEntityType as CustomFieldEntityTypeValue } from "@/lib/shared/prisma-enums"
import { phoneSearchDigits } from "@/lib/server/contact-search"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { buildDealBranchWhere } from "@/lib/server/services/analytics/deal-outcome"
import { STAGE_ORDER_BY } from "@/lib/server/services/stage/stage.repository"
import { DealFilters, DealKanbanFilters } from "./deal.types"
import { BOARD_TOP_ORDER, DealStatus } from "./deal.enums"
import { buildClosedStageWhere, buildLostStageWhere, buildWonStageWhere } from "./stage-status"

const DEAL_INCLUDE = {
  contact: { select: { id: true, name: true, email: true, phone: true } },
  owner: { select: { id: true, name: true, email: true } },
  stage: { select: { id: true, name: true, color: true } },
  pipeline: { select: { id: true, name: true } },
  leadSourceRef: { select: { id: true, name: true } },
  serviceType: { select: { id: true, key: true, name: true } },
  university: { select: { id: true, name: true } },
  faculty: { select: { id: true, name: true } },
  program: { select: { id: true, name: true, degree: true } },
}

const DEAL_DETAIL_INCLUDE = {
  ...DEAL_INCLUDE,
  contact: {
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      avatarUrl: true,
      identities: {
        select: { firstName: true, lastName: true },
        orderBy: { createdAt: "desc" as const },
        take: 1,
      },
    },
  },
  lead: { select: { id: true, firstName: true, lastName: true, name: true } },
}

type DealWriteData = {
  title?: string
  pipelineId?: string
  stageId?: string
  orgUnitId?: string | null
  contactId?: string | null
  ownerId?: string | null
  branchId?: string | null
  serviceTypeId?: string | null
  universityId?: string | null
  facultyId?: string | null
  programId?: string | null
  valueCents?: number
  currency?: string
  leadSourceId?: string | null
  leadSource?: string | null
  status?: string | null
  boardOrder?: number
  closedAt?: Date | null
  stageChangedAt?: Date | null
  tags?: string[]
}

type DealDbClient = TransactionClient | typeof prisma

type DealCreateData = DealWriteData & {
  title: string
  pipelineId: string
  stageId: string
  workspaceId: string
  boardOrder: number
  status: string
}

type DealUpdateData = DealWriteData
type DealUpdateManyData = DealWriteData

type CustomFieldValueCreateManyData = Array<{
  workspaceId: string
  entityType: CustomFieldEntityTypeValue
  entityId: string
  fieldId: string
  valueJson: InputJsonValue
}>

const INSENSITIVE_MODE = "insensitive" as const

function buildKanbanLifecycleWhere(status?: string, showClosed?: boolean): Prisma.DealWhereInput | null {
  if (status === DealStatus.WON) {
    return {
      OR: [
        { status: DealStatus.WON },
        { stage: buildWonStageWhere() },
      ],
    }
  }

  if (status === DealStatus.LOST) {
    return {
      OR: [
        { status: DealStatus.LOST },
        { stage: buildLostStageWhere() },
      ],
    }
  }

  if (status === "open" || !showClosed) {
    return {
      NOT: {
        OR: [
          { status: { in: [DealStatus.WON, DealStatus.LOST] } },
          { stage: buildClosedStageWhere() },
        ],
      },
    }
  }

  return null
}

/**
 * Kanban, eksport va boshqa bitim ro'yxatlari uchun YAGONA where-builder.
 * Shartlar `AND` massivida birlashtiriladi — lifecycle (`OR`/`NOT`) va qidiruv (`OR`)
 * bir-birini ustidan yozib yubormasligi uchun.
 */
export function buildDealBoardWhere(filters: DealKanbanFilters): Prisma.DealWhereInput {
  const {
    workspaceId,
    pipelineId,
    stageId,
    ownerId,
    branchId,
    leadSourceId,
    status,
    search,
    showClosed,
    dateRange,
  } = filters

  const and: Prisma.DealWhereInput[] = []
  const lifecycle = buildKanbanLifecycleWhere(status, showClosed)
  if (lifecycle) and.push(lifecycle)
  if (branchId) and.push(buildDealBranchWhere(workspaceId, branchId))

  if (search) {
    and.push({
      OR: [
        { title: { contains: search, mode: INSENSITIVE_MODE } },
        { contact: { is: { name: { contains: search, mode: INSENSITIVE_MODE } } } },
        { contact: { is: { email: { contains: search, mode: INSENSITIVE_MODE } } } },
        { contact: { is: { phone: { contains: phoneSearchDigits(search) ?? search } } } },
        { owner: { is: { name: { contains: search, mode: INSENSITIVE_MODE } } } },
      ],
    })
  }

  if (dateRange) {
    and.push(
      dateRange.field === "closedAt"
        ? { closedAt: { gte: dateRange.start, lte: dateRange.end } }
        : { createdAt: { gte: dateRange.start, lte: dateRange.end } }
    )
  }

  return {
    workspaceId,
    deletedAt: null,
    stage: { deletedAt: null },
    pipeline: { deletedAt: null },
    ...(pipelineId ? { pipelineId } : {}),
    ...(stageId ? { stageId } : {}),
    ...(ownerId ? { ownerId } : {}),
    ...(leadSourceId ? { leadSourceId } : {}),
    ...(and.length > 0 ? { AND: and } : {}),
  }
}

export async function findDeals(filters: DealFilters) {
  const { workspaceId, pipelineId, stageId, contactId, ownerId, status, q, leadSource, leadSourceId, page = 1, limit = 50, cursor } = filters

  const where = {
    workspaceId,
    deletedAt: null,
    ...(pipelineId && { pipelineId }),
    ...(stageId && { stageId }),
    ...(contactId && { contactId }),
    ...(ownerId && { ownerId }),
    ...(status && { status }),
    ...(leadSource && { leadSource }),
    ...(leadSourceId && { leadSourceId }),
    ...(q && {
      OR: [
        { title: { contains: q, mode: INSENSITIVE_MODE } },
        { contact: { is: { name: { contains: q, mode: INSENSITIVE_MODE } } } },
      ],
    }),
  }

  const take = limit + 1

  const [deals, total] = await Promise.all([
    prisma.deal.findMany({
      where,
      include: DEAL_INCLUDE,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : { skip: (Math.max(page, 1) - 1) * limit }),
      take,
    }),
    prisma.deal.count({ where }),
  ])

  const hasMore = deals.length > limit
  const resultDeals = hasMore ? deals.slice(0, limit) : deals
  const nextCursor = hasMore && resultDeals.length > 0 ? resultDeals[resultDeals.length - 1].id : null

  return { deals: resultDeals, total, nextCursor, hasMore }
}

export async function findDealById(id: string, workspaceId: string) {
  return prisma.deal.findFirst({
    where: { id, workspaceId, deletedAt: null },
    include: DEAL_INCLUDE,
  })
}

export async function findDealByIdForManagement(id: string, workspaceId: string) {
  return prisma.deal.findFirst({
    where: { id, workspaceId, deletedAt: null },
  })
}

export async function findStage(id: string, pipelineId: string) {
  return prisma.stage.findFirst({
    where: { id, pipelineId, deletedAt: null },
    include: {
      pipeline: {
        select: {
          id: true,
          orgUnitId: true,
        },
      },
    },
  })
}

export async function findStageByWorkspace(id: string, workspaceId: string) {
  return prisma.stage.findFirst({
    where: { id, workspaceId, deletedAt: null },
  })
}

export async function findWorkspaceMember(workspaceId: string, userId: string) {
  return prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: {
      userId: true,
      role: true,
      customRoleId: true,
      orgUnitId: true,
      branchId: true,
      departmentId: true,
      customRole: {
        select: {
          name: true,
        },
      },
    },
  })
}

export async function findContact(workspaceId: string, contactId: string, db: DealDbClient = prisma) {
  return db.contact.findFirst({
    where: { id: contactId, workspaceId, deletedAt: null },
    select: { id: true, ownerId: true },
  })
}

export async function createContact(
  input: {
    workspaceId: string
    name: string
    ownerId: string | null
    serviceTypeId: string | null
    universityId: string | null
    facultyId: string | null
    programId: string | null
  },
  db: DealDbClient = prisma
) {
  return db.contact.create({
    data: {
      workspaceId: input.workspaceId,
      name: input.name,
      ownerId: input.ownerId,
      serviceTypeId: input.serviceTypeId,
      universityId: input.universityId,
      facultyId: input.facultyId,
      programId: input.programId,
    },
    select: { id: true },
  })
}

export async function findStages(workspaceId: string, pipelineId: string) {
  return prisma.stage.findMany({
    where: { workspaceId, pipelineId, deletedAt: null },
    orderBy: STAGE_ORDER_BY,
  })
}

export const KANBAN_DEAL_ORDER_BY: Prisma.DealOrderByWithRelationInput[] = [
  { boardOrder: "asc" },
  { stageChangedAt: "desc" },
  { id: "desc" },
]

/**
 * Bitta kanban ustuni (bosqich) uchun sahifa. Prisma cursor (boardOrder, stageChangedAt, id)
 * tartibi bo'yicha to'g'ri davom ettiradi — ilgarigi `id < cursor` xatosi yo'q.
 * Kartalar uchun vazifa/xabar massivlari yuklanmaydi — faqat sanoqlar.
 */
export async function findKanbanStageDeals(params: {
  where: Prisma.DealWhereInput
  workspaceId: string
  stageId: string
  limit: number
  cursor?: string | null
}) {
  const { where, workspaceId, stageId, limit, cursor } = params

  return prisma.deal.findMany({
    where: { ...where, stageId },
    select: {
      id: true,
      title: true,
      valueCents: true,
      currency: true,
      status: true,
      boardOrder: true,
      serviceTypeId: true,
      universityId: true,
      facultyId: true,
      programId: true,
      stageId: true,
      closedAt: true,
      createdAt: true,
      stageChangedAt: true,
      tags: true,
      contact: { select: { id: true, name: true, email: true, phone: true, avatarUrl: true } },
      owner: {
        select: {
          id: true,
          name: true,
          email: true,
          avatarUrl: true,
          memberships: {
            where: { workspaceId },
            select: {
              role: true,
              customRole: { select: { name: true } },
            },
            take: 1,
          },
        },
      },
      stage: { select: { id: true, name: true, color: true, pipelineId: true } },
      serviceType: { select: { id: true, key: true, name: true } },
      university: { select: { id: true, name: true } },
      faculty: { select: { id: true, name: true } },
      program: { select: { id: true, name: true, degree: true } },
      _count: {
        select: {
          crmDocuments: true,
          internalMessages: { where: { mentions: { isEmpty: false } } },
        },
      },
    },
    orderBy: KANBAN_DEAL_ORDER_BY,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    take: limit + 1,
  })
}

/** Ustun bo'yicha soni va valyuta bo'yicha summa (server totals) */
export async function findKanbanAggregations(where: Prisma.DealWhereInput) {
  return prisma.deal.groupBy({
    by: ["stageId", "currency"],
    where,
    _count: { _all: true },
    _sum: { valueCents: true },
  })
}

/** Ustun bo'yicha muddati o'tgan vazifasi bor bitimlar soni (yuklanmagan kartalar ham kiradi) */
export async function findKanbanOverdueCounts(
  where: Prisma.DealWhereInput,
  now: Date = new Date()
): Promise<Map<string, number>> {
  const rows = await prisma.deal.groupBy({
    by: ["stageId"],
    where: { AND: [where, { tasks: { some: { deletedAt: null, isDone: false, dueAt: { lt: now } } } }] },
    _count: { _all: true },
  })
  return new Map(rows.map((row) => [row.stageId, row._count._all]))
}

export interface DealTaskStats {
  total: number
  completed: number
  overdue: number
}

/** Kanban kartalari uchun vazifa sanoqlari — har bir bitim uchun massiv yuklamasdan */
export async function findDealTaskStats(
  workspaceId: string,
  dealIds: string[],
  now: Date = new Date()
): Promise<Map<string, DealTaskStats>> {
  const stats = new Map<string, DealTaskStats>()
  if (dealIds.length === 0) return stats

  const [byDone, overdue] = await Promise.all([
    prisma.task.groupBy({
      by: ["dealId", "isDone"],
      where: { workspaceId, dealId: { in: dealIds }, deletedAt: null },
      _count: { _all: true },
    }),
    prisma.task.groupBy({
      by: ["dealId"],
      where: { workspaceId, dealId: { in: dealIds }, deletedAt: null, isDone: false, dueAt: { lt: now } },
      _count: { _all: true },
    }),
  ])

  for (const row of byDone) {
    if (!row.dealId) continue
    const entry = stats.get(row.dealId) ?? { total: 0, completed: 0, overdue: 0 }
    entry.total += row._count._all
    if (row.isDone) entry.completed += row._count._all
    stats.set(row.dealId, entry)
  }
  for (const row of overdue) {
    if (!row.dealId) continue
    const entry = stats.get(row.dealId) ?? { total: 0, completed: 0, overdue: 0 }
    entry.overdue = row._count._all
    stats.set(row.dealId, entry)
  }

  return stats
}

/**
 * `afterDealId` kartasidan keyin joy ochadi va ko'chirilayotgan bitim olishi kerak bo'lgan boardOrder'ni
 * qaytaradi. Karta berilmasa yoki bu ustunda topilmasa — ustun boshi.
 */
export async function openBoardSlotAfter(
  workspaceId: string,
  stageId: string,
  afterDealId?: string | null
): Promise<number> {
  const after = afterDealId
    ? await prisma.deal.findFirst({
        where: { id: afterDealId, workspaceId, stageId, deletedAt: null },
        select: { id: true, boardOrder: true, stageChangedAt: true },
      })
    : null
  if (!after) return BOARD_TOP_ORDER

  // KANBAN_DEAL_ORDER_BY bo'yicha `after`dan keyin turgan hamma karta bittaga suriladi
  const { id, boardOrder, stageChangedAt } = after
  await prisma.deal.updateMany({
    where: {
      workspaceId,
      stageId,
      deletedAt: null,
      OR: [
        { boardOrder: { gt: boardOrder } },
        { boardOrder, stageChangedAt: { lt: stageChangedAt } },
        { boardOrder, stageChangedAt, id: { lt: id } },
      ],
    },
    data: { boardOrder: { increment: 1 } },
  })
  return boardOrder + 1
}

export interface BoardOrderRow {
  id: string
  boardOrder: number
}

/**
 * `orderedIds` o'zi egallab turgan joylarga yangi tartibda qo'yiladi, qolgan kartalar o'rnida qoladi:
 * xodim ustunning faqat bir qismini ko'rayotgan bo'lishi mumkin. Teng qiymatlar ajratiladi.
 * `rows` — ustunning hamma kartasi ko'rinish tartibida. Faqat o'zgargan qatorlar qaytadi.
 */
export function planBoardReorder(rows: BoardOrderRow[], orderedIds: string[]): BoardOrderRow[] {
  const currentOrder = new Map(rows.map((row) => [row.id, row.boardOrder]))
  const reordered = new Set(orderedIds)
  const changed: BoardOrderRow[] = []
  let nextReordered = 0
  let previous = -1
  for (const row of rows) {
    const id = reordered.has(row.id) ? orderedIds[nextReordered++] : row.id
    const boardOrder = Math.max(row.boardOrder, previous + 1)
    if (currentOrder.get(id) !== boardOrder) changed.push({ id, boardOrder })
    previous = boardOrder
  }
  return changed
}

/** Ustun ichidagi tartibni saqlash: faqat `boardOrder` yangilanadi (egasi/orgUnit o'zgarmaydi). */
export async function reorderDealsInStage(params: {
  workspaceId: string
  stageId: string
  orderedIds: string[]
}): Promise<number> {
  const { workspaceId, stageId, orderedIds } = params

  return prisma.$transaction(async (tx: TransactionClient) => {
    const rows = await tx.deal.findMany({
      where: { workspaceId, stageId, deletedAt: null },
      select: { id: true, boardOrder: true },
      orderBy: KANBAN_DEAL_ORDER_BY,
    })
    const stageDealIds = new Set(rows.map((row) => row.id))
    if (orderedIds.some((id) => !stageDealIds.has(id))) {
      throw new Error("deal_reorder_mismatch")
    }

    const changed = planBoardReorder(rows, orderedIds)
    if (changed.length > 0) {
      await tx.$executeRaw`
        UPDATE "Deal" AS d
        SET "boardOrder" = v."boardOrder"
        FROM jsonb_to_recordset(${JSON.stringify(changed)}::jsonb) AS v("id" text, "boardOrder" int)
        WHERE d."id" = v."id"
          AND d."workspaceId" = ${workspaceId}
          AND d."stageId" = ${stageId}
          AND d."deletedAt" IS NULL
      `
    }

    return orderedIds.length
  }, { timeout: 20_000 })
}

// --- Write Operations ---

export async function createDeal(data: DealCreateData) {
  return prisma.deal.create({
    data: {
      title: data.title,
      pipelineId: data.pipelineId,
      stageId: data.stageId,
      ...(typeof data.orgUnitId !== "undefined" ? { orgUnitId: data.orgUnitId } : {}),
      workspaceId: data.workspaceId,
      boardOrder: data.boardOrder,
      status: data.status,
      ...(typeof data.valueCents === "number" ? { valueCents: data.valueCents } : {}),
      ...(data.currency ? { currency: data.currency } : {}),
      ...(data.leadSourceId ? { leadSourceId: data.leadSourceId } : {}),
      ...(data.leadSource ? { leadSource: data.leadSource } : {}),
      ...(data.ownerId ? { ownerId: data.ownerId } : {}),
      ...(data.contactId ? { contactId: data.contactId } : {}),
      ...(data.branchId ? { branchId: data.branchId } : {}),
      ...(data.serviceTypeId ? { serviceTypeId: data.serviceTypeId } : {}),
      ...(data.universityId ? { universityId: data.universityId } : {}),
      ...(data.facultyId ? { facultyId: data.facultyId } : {}),
      ...(data.programId ? { programId: data.programId } : {}),
      ...(data.closedAt ? { closedAt: data.closedAt } : {}),
      ...(data.stageChangedAt ? { stageChangedAt: data.stageChangedAt } : {}),
      ...(data.tags ? { tags: data.tags } : {}),
    },
    include: {
      contact: { select: { id: true, name: true, email: true, phone: true } },
      owner: { select: { id: true, name: true, email: true } },
      stage: { select: { id: true, name: true, color: true } },
      pipeline: { select: { id: true, name: true } },
      serviceType: { select: { id: true, key: true, name: true } },
      university: { select: { id: true, name: true } },
      faculty: { select: { id: true, name: true } },
      program: { select: { id: true, name: true, degree: true } },
    },
  })
}

export async function createDealSummary(
  data: DealCreateData & {
    utmSource?: string | null
    utmMedium?: string | null
    utmCampaign?: string | null
    utmTerm?: string | null
    utmContent?: string | null
  },
  db: DealDbClient = prisma
) {
  return db.deal.create({
    data: {
      title: data.title,
      pipelineId: data.pipelineId,
      stageId: data.stageId,
      ...(typeof data.orgUnitId !== "undefined" ? { orgUnitId: data.orgUnitId } : {}),
      workspaceId: data.workspaceId,
      boardOrder: data.boardOrder,
      status: data.status,
      ...(typeof data.valueCents === "number" ? { valueCents: data.valueCents } : {}),
      ...(data.currency ? { currency: data.currency } : {}),
      ...(data.leadSourceId ? { leadSourceId: data.leadSourceId } : {}),
      ...(data.leadSource ? { leadSource: data.leadSource } : {}),
      ...(data.ownerId ? { ownerId: data.ownerId } : {}),
      ...(data.contactId ? { contactId: data.contactId } : {}),
      ...(data.branchId ? { branchId: data.branchId } : {}),
      ...(data.serviceTypeId ? { serviceTypeId: data.serviceTypeId } : {}),
      ...(data.universityId ? { universityId: data.universityId } : {}),
      ...(data.facultyId ? { facultyId: data.facultyId } : {}),
      ...(data.programId ? { programId: data.programId } : {}),
      ...(data.closedAt ? { closedAt: data.closedAt } : {}),
      ...(data.stageChangedAt ? { stageChangedAt: data.stageChangedAt } : {}),
      ...(data.tags ? { tags: data.tags } : {}),
      ...("utmSource" in data ? { utmSource: data.utmSource ?? null } : {}),
      ...("utmMedium" in data ? { utmMedium: data.utmMedium ?? null } : {}),
      ...("utmCampaign" in data ? { utmCampaign: data.utmCampaign ?? null } : {}),
      ...("utmTerm" in data ? { utmTerm: data.utmTerm ?? null } : {}),
      ...("utmContent" in data ? { utmContent: data.utmContent ?? null } : {}),
    },
    select: { id: true, pipelineId: true, stageId: true, leadSourceId: true },
  })
}

export async function createCustomFieldValues(data: CustomFieldValueCreateManyData) {
  return prisma.customFieldValue.createMany({ data })
}

export async function updateDeal(id: string, workspaceId: string, data: DealUpdateData) {
  const updateData = {
    ...(typeof data.title !== "undefined" ? { title: data.title } : {}),
    ...(typeof data.pipelineId !== "undefined" ? { pipelineId: data.pipelineId } : {}),
    ...(typeof data.stageId !== "undefined" ? { stageId: data.stageId } : {}),
    ...(typeof data.orgUnitId !== "undefined" ? { orgUnitId: data.orgUnitId } : {}),
    ...(typeof data.contactId !== "undefined" ? { contactId: data.contactId } : {}),
    ...(typeof data.ownerId !== "undefined" ? { ownerId: data.ownerId } : {}),
    ...(typeof data.branchId !== "undefined" ? { branchId: data.branchId } : {}),
    ...(typeof data.serviceTypeId !== "undefined" ? { serviceTypeId: data.serviceTypeId } : {}),
    ...(typeof data.universityId !== "undefined" ? { universityId: data.universityId } : {}),
    ...(typeof data.facultyId !== "undefined" ? { facultyId: data.facultyId } : {}),
    ...(typeof data.programId !== "undefined" ? { programId: data.programId } : {}),
    ...(typeof data.valueCents !== "undefined" ? { valueCents: data.valueCents } : {}),
    ...(typeof data.currency !== "undefined" ? { currency: data.currency } : {}),
    ...(typeof data.leadSourceId !== "undefined" ? { leadSourceId: data.leadSourceId } : {}),
    ...(typeof data.leadSource !== "undefined" ? { leadSource: data.leadSource } : {}),
    ...(typeof data.status !== "undefined" && data.status !== null ? { status: data.status } : {}),
    ...(typeof data.boardOrder !== "undefined" ? { boardOrder: data.boardOrder } : {}),
    ...(typeof data.closedAt !== "undefined" ? { closedAt: data.closedAt } : {}),
    ...(typeof data.stageChangedAt !== "undefined" && data.stageChangedAt !== null
      ? { stageChangedAt: data.stageChangedAt }
      : {}),
    ...(typeof data.tags !== "undefined" ? { tags: data.tags } : {}),
    // Har qanday o'zgarish optimistic locking versiyasini oshiradi
    version: { increment: 1 },
  }

  return prisma.deal.update({
    where: { id, workspaceId },
    data: updateData,
    include: {
      contact: { select: { id: true, name: true, email: true, phone: true } },
      owner: { select: { id: true, name: true, email: true } },
      stage: { select: { id: true, name: true, color: true } },
      pipeline: { select: { id: true, name: true } },
      serviceType: { select: { id: true, key: true, name: true } },
      university: { select: { id: true, name: true } },
      faculty: { select: { id: true, name: true } },
      program: { select: { id: true, name: true, degree: true } },
    },
  })
}

export async function updateDealWithInput(id: string, workspaceId: string, data: Prisma.DealUpdateInput) {
  return prisma.deal.update({
    where: { id, workspaceId },
    data,
  })
}

export async function updateManyDealsWithInput(
  workspaceId: string,
  dealIds: string[],
  data: Prisma.DealUpdateManyMutationInput
) {
  return prisma.deal.updateMany({
    where: {
      id: { in: dealIds },
      workspaceId,
    },
    data,
  })
}

export async function deleteDeal(id: string, workspaceId: string) {
  return prisma.deal.delete({ where: { id, workspaceId } })
}

/** O'chirilgan bitimlar sonini qaytaradi: 0 — bitim yo'q yoki allaqachon savatchada */
export async function softDeleteDealCascade(workspaceId: string, dealId: string, deletedAt: Date): Promise<number> {
  const [deal] = await prisma.$transaction([
    prisma.deal.updateMany({ where: { id: dealId, workspaceId, deletedAt: null }, data: { deletedAt } }),
    prisma.task.updateMany({ where: { dealId, workspaceId, deletedAt: null }, data: { deletedAt } }),
    prisma.note.updateMany({ where: { dealId, workspaceId, deletedAt: null }, data: { deletedAt } }),
  ])
  return deal.count
}

export async function softDeleteManyDealsCascade(workspaceId: string, dealIds: string[], deletedAt: Date) {
  await prisma.$transaction([
    prisma.deal.updateMany({ where: { id: { in: dealIds }, workspaceId }, data: { deletedAt } }),
    prisma.task.updateMany({ where: { dealId: { in: dealIds }, workspaceId, deletedAt: null }, data: { deletedAt } }),
    prisma.note.updateMany({ where: { dealId: { in: dealIds }, workspaceId, deletedAt: null }, data: { deletedAt } }),
  ])
}

export async function bulkUpdateDeals(
  workspaceId: string, 
  dealIds: string[], 
  data: DealUpdateManyData
) {
  const updateData = {
    ...(typeof data.title !== "undefined" ? { title: data.title } : {}),
    ...(typeof data.pipelineId !== "undefined" ? { pipelineId: data.pipelineId } : {}),
    ...(typeof data.stageId !== "undefined" ? { stageId: data.stageId } : {}),
    ...(typeof data.orgUnitId !== "undefined" ? { orgUnitId: data.orgUnitId } : {}),
    ...(typeof data.contactId !== "undefined" ? { contactId: data.contactId } : {}),
    ...(typeof data.ownerId !== "undefined" ? { ownerId: data.ownerId } : {}),
    ...(typeof data.branchId !== "undefined" ? { branchId: data.branchId } : {}),
    ...(typeof data.serviceTypeId !== "undefined" ? { serviceTypeId: data.serviceTypeId } : {}),
    ...(typeof data.universityId !== "undefined" ? { universityId: data.universityId } : {}),
    ...(typeof data.facultyId !== "undefined" ? { facultyId: data.facultyId } : {}),
    ...(typeof data.programId !== "undefined" ? { programId: data.programId } : {}),
    ...(typeof data.valueCents !== "undefined" ? { valueCents: data.valueCents } : {}),
    ...(typeof data.currency !== "undefined" ? { currency: data.currency } : {}),
    ...(typeof data.leadSourceId !== "undefined" ? { leadSourceId: data.leadSourceId } : {}),
    ...(typeof data.leadSource !== "undefined" ? { leadSource: data.leadSource } : {}),
    ...(typeof data.status !== "undefined" && data.status !== null ? { status: data.status } : {}),
    ...(typeof data.boardOrder !== "undefined" ? { boardOrder: data.boardOrder } : {}),
    ...(typeof data.closedAt !== "undefined" ? { closedAt: data.closedAt } : {}),
    ...(typeof data.stageChangedAt !== "undefined" && data.stageChangedAt !== null
      ? { stageChangedAt: data.stageChangedAt }
      : {}),
    ...(typeof data.tags !== "undefined" ? { tags: data.tags } : {}),
    version: { increment: 1 },
  }

  return prisma.deal.updateMany({
    where: {
      id: { in: dealIds },
      workspaceId,
      deletedAt: null,
    },
    data: updateData,
  })
}

export async function findBulkAccessRows(workspaceId: string, ids: string[]) {
  return prisma.deal.findMany({
    where: { workspaceId, id: { in: ids }, deletedAt: null },
    select: { id: true, ownerId: true },
  })
}

export async function findDealsForExport(workspaceId: string, filters: {
  pipelineId?: string
  stageId?: string
  status?: string
  ownerId?: string
  leadSourceId?: string
}) {
  const where = {
    workspaceId,
    deletedAt: null,
    ...(filters.pipelineId && { pipelineId: filters.pipelineId }),
    ...(filters.stageId && { stageId: filters.stageId }),
    ...(filters.status && { status: filters.status }),
    ...(filters.ownerId && { ownerId: filters.ownerId }),
    ...(filters.leadSourceId && { leadSourceId: filters.leadSourceId }),
  }

  return prisma.deal.findMany({
    where,
    include: {
      contact: { select: { id: true, name: true, email: true, phone: true } },
      owner: { select: { id: true, name: true, email: true } },
      stage: { select: { id: true, name: true } },
      pipeline: { select: { id: true, name: true } },
      leadSourceRef: { select: { id: true, name: true } },
      serviceType: { select: { id: true, key: true, name: true } },
      university: { select: { id: true, name: true } },
      faculty: { select: { id: true, name: true } },
      program: { select: { id: true, name: true, degree: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 10000,
  })
}

export async function countDealsByWhere(where: Prisma.DealWhereInput) {
  return prisma.deal.count({ where })
}

const DEAL_EXPORT_INCLUDE = {
  pipeline: { select: { name: true } },
  stage: { select: { name: true } },
  contact: { select: { name: true, email: true } },
  owner: { select: { name: true, email: true } },
} as const

/** Offset sahifalash (eski API). Tartib (createdAt, id) bo'yicha deterministik. */
export async function findDealExportChunk(where: Prisma.DealWhereInput, skip: number, take: number) {
  return prisma.deal.findMany({
    where,
    include: DEAL_EXPORT_INCLUDE,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip,
    take,
  })
}

/**
 * Eksport uchun keyset (cursor) sahifalash: (createdAt desc, id desc) — eksport davomida
 * yangi bitim qo'shilsa ham dublikat/tushib qolish bo'lmaydi.
 */
export async function findDealExportChunkAfter(where: Prisma.DealWhereInput, cursor: string | null, take: number) {
  return prisma.deal.findMany({
    where,
    include: DEAL_EXPORT_INCLUDE,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    take,
  })
}

export async function findExportAdmins(workspaceId: string, excludedUserId: string) {
  return prisma.workspaceMember.findMany({
    where: {
      workspaceId,
      role: "admin",
      userId: { not: excludedUserId },
    },
    select: { userId: true },
  })
}

export async function findDealTimeline(workspaceId: string, dealId: string) {
  return prisma.timelineEvent.findMany({
    where: {
      workspaceId,
      entityType: "deal",
      entityId: dealId,
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  })
}

/** O'chirilgan bosqichlar ham kiradi: tarixda ularning nomi ko'rinishi kerak */
export async function findStageNames(workspaceId: string, stageIds: string[]) {
  return prisma.stage.findMany({
    where: { workspaceId, id: { in: stageIds } },
    select: { id: true, name: true },
  })
}

export async function createDealTimelineEvent(input: {
  workspaceId: string
  dealId: string
  type: string
  payloadJson: Prisma.InputJsonValue
}) {
  await prisma.timelineEvent.create({
    data: {
      workspaceId: input.workspaceId,
      entityType: "deal",
      entityId: input.dealId,
      type: input.type,
      payloadJson: input.payloadJson,
    },
  })
}

export async function findSerializedDeal(workspaceId: string, dealId: string) {
  const [deal, customFieldValues] = await Promise.all([
    prisma.deal.findFirst({
      where: { id: dealId, workspaceId, deletedAt: null },
      include: DEAL_DETAIL_INCLUDE,
    }),
    prisma.customFieldValue.findMany({
      where: {
        workspaceId,
        entityType: "deal",
        entityId: dealId,
      },
      include: { field: true },
    }),
  ])

  if (!deal) {
    return null
  }

  const customFields = customFieldValues.map((cfv) => ({
    id: cfv.id,
    fieldId: cfv.fieldId,
    valueString: cfv.valueString,
    valueNumber: cfv.valueNumber != null ? Number(cfv.valueNumber) : null,
    valueBool: cfv.valueBool,
    valueDate: cfv.valueDate,
    valueJson: cfv.valueJson,
    field: cfv.field,
  }))

  return { ...deal, customFields }
}

export async function findSerializedDealWithoutCustomFields(workspaceId: string, dealId: string) {
  return prisma.deal.findFirst({
    where: { id: dealId, workspaceId, deletedAt: null },
    include: DEAL_DETAIL_INCLUDE,
  })
}

export async function runDealTransaction<T>(
  handler: (tx: TransactionClient) => Promise<T>,
  options?: { timeout?: number }
): Promise<T> {
  return prisma.$transaction(async (tx: TransactionClient) => handler(tx), options)
}

export async function createDealWithCustomFields(
  createData: DealCreateMutationDataForTransaction,
  customFieldValues: Array<{
    workspaceId: string
    entityType: CustomFieldEntityTypeValue
    fieldId: string
    valueJson: InputJsonValue
  }>
) {
  return prisma.$transaction(async (tx: TransactionClient) => {
    const newDeal = await tx.deal.create({
      data: createData,
      include: {
        contact: { select: { id: true, name: true, email: true, phone: true } },
        owner: { select: { id: true, name: true, email: true } },
        stage: { select: { id: true, name: true, color: true } },
        pipeline: { select: { id: true, name: true } },
      },
    })

    if (customFieldValues.length > 0) {
      const createData = customFieldValues.map((fieldValue) => ({
        ...fieldValue,
        entityId: newDeal.id,
      }))
      await tx.customFieldValue.createMany({
        data: createData,
      })
    }

    return newDeal
  })
}

interface DealCreateMutationDataForTransaction {
  title: string
  pipelineId: string
  stageId: string
  orgUnitId?: string | null
  workspaceId: string
  boardOrder: number
  status: string
  contactId?: string
  ownerId?: string
  serviceTypeId?: string | null
  universityId?: string | null
  facultyId?: string | null
  programId?: string | null
  valueCents?: number
  currency?: string
  leadSourceId?: string
  closedAt?: Date
}
