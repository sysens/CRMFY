import type { Prisma } from "@prisma/client"

import { escapeLikePattern, phoneSearchDigits } from "@/lib/server/contact-search"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { getWorkspaceLeadStageFilterIds } from "@/lib/server/lead-stages"
import { BOARD_TOP_ORDER, DealStatus } from "@/lib/server/services/deal/deal.enums"

type LeadDbClient = TransactionClient | typeof prisma

const HIDDEN_LEAD_STATUSES = ["CONVERTED", "QUALIFIED"] as const
const INSENSITIVE_MODE = "insensitive" as const

const leadListInclude = {
  owner: { select: { id: true, name: true, email: true } },
  leadSource: { select: { id: true, name: true, slug: true } },
  serviceType: { select: { id: true, key: true, name: true } },
  university: { select: { id: true, name: true } },
  faculty: { select: { id: true, name: true } },
  program: { select: { id: true, name: true, degree: true } },
} as const

const leadDetailInclude = {
  ...leadListInclude,
  contact: {
    select: {
      name: true,
      phone: true,
      email: true,
      identities: {
        select: {
          provider: true,
          username: true,
          externalId: true,
        },
      },
    },
  },
  notes: {
    where: { deletedAt: null },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      id: true,
      body: true,
      createdAt: true,
      author: { select: { name: true } },
    },
  },
  tasks: {
    where: { deletedAt: null },
    orderBy: { dueAt: "asc" },
    take: 100,
    select: {
      id: true,
      title: true,
      description: true,
      dueAt: true,
      isDone: true,
      ownerId: true,
      owner: { select: { id: true, name: true, email: true, avatarUrl: true } },
      assignees: { select: { id: true, name: true, email: true, avatarUrl: true } },
    },
  },
} as const

interface LeadListFilters {
  workspaceId: string
  q?: string
  status?: string
  leadSourceId?: string
  ownerId?: string
  page?: number
  limit?: number
  cursor?: string | null
}

interface LeadWriteData {
  contactId?: string | null
  title?: string | null
  firstName?: string | null
  lastName?: string | null
  name?: string | null
  phone?: string | null
  email?: string | null
  serviceTypeId?: string | null
  universityId?: string | null
  facultyId?: string | null
  programId?: string | null
  leadSourceId?: string | null
  ownerId?: string
  orgUnitId?: string | null
  status?: string
  statusChangedAt?: Date
  boardOrder?: number
}

interface LeadCreateData extends LeadWriteData {
  workspaceId: string
  ownerId: string
  status: string
  boardOrder: number
}

interface LeadConversionSource {
  id: string
  status: string
  title: string | null
  name: string | null
  phone: string | null
  email: string | null
  ownerId: string | null
  contactId: string | null
  orgUnitId: string | null
  leadSourceId: string | null
  serviceTypeId: string | null
  universityId: string | null
  facultyId: string | null
  programId: string | null
  utmSource: string | null
  utmMedium: string | null
  utmCampaign: string | null
}

/** Teng boardOrder'da ustunga oxirgi kelgan lid birinchi turadi (yangi va ko'chirilgan lidlar BOARD_TOP_ORDER oladi) */
const LEAD_BOARD_ORDER_BY = [
  { boardOrder: "asc" },
  { statusChangedAt: "desc" },
  { id: "desc" },
] satisfies Prisma.LeadOrderByWithRelationInput[]

/**
 * Ustunda `afterLeadId` kartasidan keyin (null yoki topilmasa — ustun boshida) joy ochadi va yangi boardOrder'ni qaytaradi.
 * Keyingi kartalar 2 taga suriladi: o'z ustunida ko'chgan lidning statusChangedAt'i eski qoladi, teng tartib uni siljitib yuborardi.
 */
export async function openLeadBoardSlotAfter(
  params: { workspaceId: string; statusKeys: readonly string[]; afterLeadId: string | null },
  db: LeadDbClient = prisma
): Promise<number> {
  const { workspaceId, afterLeadId } = params
  const statuses = expandLeadStatusKeys(workspaceId, params.statusKeys)
  const after = afterLeadId
    ? await db.lead.findFirst({
        where: { id: afterLeadId, workspaceId, deletedAt: null, status: { in: statuses } },
        select: { id: true, boardOrder: true, statusChangedAt: true },
      })
    : null

  await db.lead.updateMany({
    where: {
      workspaceId,
      deletedAt: null,
      status: { in: statuses },
      ...(after
        ? {
            OR: [
              { boardOrder: { gt: after.boardOrder } },
              { boardOrder: after.boardOrder, statusChangedAt: { lt: after.statusChangedAt } },
              { boardOrder: after.boardOrder, statusChangedAt: after.statusChangedAt, id: { lt: after.id } },
            ],
          }
        : {}),
    },
    data: { boardOrder: { increment: 2 } },
  })

  return after ? after.boardOrder + 1 : BOARD_TOP_ORDER
}

/** Karta lidga bog'langan mijozning ismi/telefonini ko'rsatadi, shuning uchun qidiruv uni ham qamraydi */
function buildLeadSearchWhere(q: string): Prisma.LeadWhereInput {
  const contains = { contains: escapeLikePattern(q), mode: INSENSITIVE_MODE }
  const phone = { contains: phoneSearchDigits(q) ?? contains.contains }
  return {
    OR: [
      { title: contains },
      { name: contains },
      { email: contains },
      { phone },
      { contact: { is: { OR: [{ name: contains }, { email: contains }, { phone }] } } },
    ],
  }
}

export async function findLeads(filters: LeadListFilters) {
  const {
    workspaceId,
    q,
    status,
    leadSourceId,
    ownerId,
    page = 1,
    limit = 50,
    cursor,
  } = filters
  const statusFilterIds = getWorkspaceLeadStageFilterIds(workspaceId, status)

  const where = {
    workspaceId,
    deletedAt: null,
    ...(statusFilterIds.length > 0
      ? {
          status: { in: statusFilterIds },
        }
      : {
          status: { notIn: [...HIDDEN_LEAD_STATUSES] },
        }),
    ...(leadSourceId ? { leadSourceId } : {}),
    ...(ownerId ? { ownerId } : {}),
    ...(q ? buildLeadSearchWhere(q) : {}),
  }

  const take = limit + 1
  const [leads, total] = await Promise.all([
    prisma.lead.findMany({
      where,
      include: leadListInclude,
      orderBy: LEAD_BOARD_ORDER_BY,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : { skip: (page - 1) * limit }),
      take,
    }),
    prisma.lead.count({ where }),
  ])

  const hasMore = leads.length > limit
  const resultLeads = hasMore ? leads.slice(0, limit) : leads
  const nextCursor = hasMore && resultLeads.length > 0 ? resultLeads[resultLeads.length - 1].id : null

  return {
    leads: resultLeads,
    total,
    nextCursor,
    hasMore,
  }
}

export async function findLeadById(id: string, workspaceId: string, db: LeadDbClient = prisma) {
  return db.lead.findFirst({
    where: { id, workspaceId, deletedAt: null },
    include: leadDetailInclude,
  })
}

export async function findLeadStatusRecord(id: string, workspaceId: string, db: LeadDbClient = prisma) {
  return db.lead.findFirst({
    where: { id, workspaceId, deletedAt: null },
    select: { status: true, ownerId: true },
  })
}

export async function createLeadRecord(data: LeadCreateData, db: LeadDbClient = prisma) {
  return db.lead.create({
    data,
    include: leadListInclude,
  })
}

export async function updateLeadRecord(
  id: string,
  workspaceId: string,
  data: LeadWriteData,
  db: LeadDbClient = prisma
) {
  return db.lead.update({
    where: { id, workspaceId },
    data,
    include: leadDetailInclude,
  })
}

export async function softDeleteLeadRecord(id: string, workspaceId: string, db: LeadDbClient = prisma) {
  await db.lead.update({
    where: { id, workspaceId },
    data: { deletedAt: new Date() },
  })
}

// ---------------------------------------------------------------------------
// Kanban: har bir ustun alohida sahifalanadi, vazifa/xabar massivlari yuklanmaydi
// ---------------------------------------------------------------------------

export interface LeadKanbanScope {
  workspaceId: string
  /** Faqat shu egasi (yoki egasiz) lidlar; undefined — hammasi */
  ownerId?: string
  pipelineId?: string | null
  /** Bitim voronkasida faol bitimlar bo'lsa — lid bitim bosqichi bo'yicha joylanadi (eski xatti-harakat) */
  useDealMapping: boolean
  /** Doska qidiruvi va manba filtri */
  q?: string
  leadSourceId?: string
  /** Konvertatsiya ustuni sanog'i uchun: bitimga o'tgan lidlar doskada ko'rsatilmaydi, lekin sanaladi */
  includeConverted?: boolean
}

export interface LeadKanbanColumnQuery extends LeadKanbanScope {
  columnId: string
  /** Ustunga tushadigan status kalitlari (normallashtirilgan, legacy fallback bilan) */
  statusKeys: readonly string[]
  limit: number
  cursor?: string | null
}

function expandLeadStatusKeys(workspaceId: string, keys: readonly string[]): string[] {
  return Array.from(new Set(keys.flatMap((key) => getWorkspaceLeadStageFilterIds(workspaceId, key))))
}

function buildKanbanScopeWhere(scope: LeadKanbanScope): Prisma.LeadWhereInput & { AND: Prisma.LeadWhereInput[] } {
  const hiddenLeadStatuses = scope.includeConverted ? [] : expandLeadStatusKeys(scope.workspaceId, HIDDEN_LEAD_STATUSES)
  const unassignedLeadStatuses = getWorkspaceLeadStageFilterIds(scope.workspaceId, "UNASSIGNED")
  // Owner-scope qo'llanganda (non-admin) UNASSIGNED ("Saralanmaganlar") ko'rinmaydi;
  // webhook/form orqali yaratilgan egasiz lidlar (per-user rejim) ko'rinadi.
  const blocklist = scope.ownerId ? [...hiddenLeadStatuses, ...unassignedLeadStatuses] : hiddenLeadStatuses

  return {
    workspaceId: scope.workspaceId,
    deletedAt: null,
    status: { notIn: blocklist },
    ...(scope.leadSourceId ? { leadSourceId: scope.leadSourceId } : {}),
    ...(scope.ownerId ? { OR: [{ ownerId: scope.ownerId }, { ownerId: null }] } : {}),
    // AND ichida: egasi bo'yicha OR cheklovini qidiruvning OR sharti almashtirib qo'ymasligi uchun
    AND: scope.q ? [buildLeadSearchWhere(scope.q)] : [],
  }
}

function buildKanbanColumnWhere(query: LeadKanbanColumnQuery): Prisma.LeadWhereInput {
  const statusIds = expandLeadStatusKeys(query.workspaceId, query.statusKeys)
  const pipelineDealsWhere = {
    workspaceId: query.workspaceId,
    deletedAt: null,
    ...(query.pipelineId ? { pipelineId: query.pipelineId } : {}),
  }

  const columnCondition: Prisma.LeadWhereInput =
    query.useDealMapping && query.pipelineId
      ? {
          OR: [
            { status: { in: statusIds }, deals: { none: pipelineDealsWhere } },
            {
              deals: {
                some: {
                  ...pipelineDealsWhere,
                  stageId: { in: expandLeadStatusKeys(query.workspaceId, [query.columnId]) },
                },
              },
            },
          ],
        }
      : { status: { in: statusIds } }

  const scopeWhere = buildKanbanScopeWhere(query)
  return {
    ...scopeWhere,
    AND: [...scopeWhere.AND, columnCondition],
  }
}

function kanbanLeadInclude(workspaceId: string, pipelineId?: string | null) {
  return {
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
    leadSource: true,
    contact: { select: { id: true, name: true, email: true, phone: true, avatarUrl: true } },
    serviceType: { select: { id: true, key: true, name: true } },
    university: { select: { id: true, name: true } },
    faculty: { select: { id: true, name: true } },
    program: { select: { id: true, name: true, degree: true } },
    deals: {
      where: {
        workspaceId,
        deletedAt: null,
        ...(pipelineId ? { pipelineId } : {}),
      },
      select: { stageId: true },
      orderBy: { createdAt: "desc" as const },
      take: 1,
    },
    _count: {
      select: {
        crmDocuments: true,
        notes: { where: { deletedAt: null } },
      },
    },
  } satisfies Prisma.LeadInclude
}

export async function findKanbanColumnLeads(query: LeadKanbanColumnQuery, db: LeadDbClient = prisma) {
  return db.lead.findMany({
    where: buildKanbanColumnWhere(query),
    include: kanbanLeadInclude(query.workspaceId, query.pipelineId),
    orderBy: LEAD_BOARD_ORDER_BY,
    ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    take: query.limit + 1,
  })
}

export async function countKanbanColumnLeads(query: LeadKanbanColumnQuery, db: LeadDbClient = prisma) {
  return db.lead.count({ where: buildKanbanColumnWhere(query) })
}

/** Bitta kartani (realtime yangilash uchun) board ko'rinish qoidalari bilan o'qish */
export async function findKanbanLeadCard(scope: LeadKanbanScope, leadId: string, db: LeadDbClient = prisma) {
  return db.lead.findFirst({
    where: { ...buildKanbanScopeWhere(scope), id: leadId },
    include: kanbanLeadInclude(scope.workspaceId, scope.pipelineId),
  })
}

/**
 * Lid voronkasida har doim false: u yerda lidning o'z statusi hal qiladi. Aks holda eski forma bitimi
 * kartani ushlab turadi va ustun almashtirilgach karta joyiga qaytib qoladi.
 */
export async function pipelineHasActiveDeals(workspaceId: string, pipelineId: string, db: LeadDbClient = prisma) {
  const deal = await db.deal.findFirst({
    where: { workspaceId, pipelineId, deletedAt: null, pipeline: { entityType: { not: "leads" } } },
    select: { id: true },
  })
  return Boolean(deal)
}

export interface LeadTaskStats {
  total: number
  completed: number
  overdue: number
}

export async function findLeadTaskStats(
  workspaceId: string,
  leadIds: string[],
  now: Date = new Date(),
  db: LeadDbClient = prisma
): Promise<Map<string, LeadTaskStats>> {
  const stats = new Map<string, LeadTaskStats>()
  if (leadIds.length === 0) return stats

  const [byDone, overdue] = await Promise.all([
    db.task.groupBy({
      by: ["leadId", "isDone"],
      where: { workspaceId, leadId: { in: leadIds }, deletedAt: null },
      _count: { _all: true },
    }),
    db.task.groupBy({
      by: ["leadId"],
      where: { workspaceId, leadId: { in: leadIds }, deletedAt: null, isDone: false, dueAt: { lt: now } },
      _count: { _all: true },
    }),
  ])

  for (const row of byDone) {
    if (!row.leadId) continue
    const entry = stats.get(row.leadId) ?? { total: 0, completed: 0, overdue: 0 }
    entry.total += row._count._all
    if (row.isDone) entry.completed += row._count._all
    stats.set(row.leadId, entry)
  }
  for (const row of overdue) {
    if (!row.leadId) continue
    const entry = stats.get(row.leadId) ?? { total: 0, completed: 0, overdue: 0 }
    entry.overdue = row._count._all
    stats.set(row.leadId, entry)
  }

  return stats
}

/** Ustun ichidagi tartib: faqat boardOrder o'zgaradi */
export async function setLeadBoardOrder(id: string, workspaceId: string, boardOrder: number, db: LeadDbClient = prisma) {
  await db.lead.updateMany({
    where: { id, workspaceId, deletedAt: null },
    data: { boardOrder },
  })
}

/**
 * Lidning yutqazilmagan bitimi bormi. Lid voronkasida qolgan eski forma bitimlari hisobga olinmaydi —
 * ular hech qaysi doskada ko'rinmaydi.
 */
export async function leadHasLiveDeal(workspaceId: string, leadId: string, db: LeadDbClient = prisma): Promise<boolean> {
  const deal = await db.deal.findFirst({
    where: {
      workspaceId,
      leadId,
      deletedAt: null,
      status: { not: DealStatus.LOST },
      pipeline: { entityType: { not: "leads" } },
    },
    select: { id: true },
  })
  return Boolean(deal)
}

export async function findLegacyKanbanLeads(workspaceId: string, ownerId?: string, db: LeadDbClient = prisma) {
  return db.lead.findMany({
    where: {
      workspaceId,
      deletedAt: null,
      status: { notIn: [...HIDDEN_LEAD_STATUSES] },
      ...(ownerId ? { ownerId } : {}),
    },
    include: {
      owner: { select: { id: true, name: true, avatarUrl: true } },
      leadSource: { select: { id: true, name: true } },
    },
    orderBy: [{ boardOrder: "asc" }, { createdAt: "desc" }],
  })
}

export async function findWorkspaceMember(workspaceId: string, userId: string, db: LeadDbClient = prisma) {
  return db.workspaceMember.findUnique({
    where: {
      workspaceId_userId: {
        workspaceId,
        userId,
      },
    },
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

export async function findLeadSourceForWorkspace(
  workspaceId: string,
  leadSourceId: string,
  db: LeadDbClient = prisma
) {
  return db.leadSource.findFirst({
    where: {
      id: leadSourceId,
      workspaceId,
    },
    select: { id: true, slug: true },
  })
}

export async function runLeadTransaction<T>(
  handler: (tx: TransactionClient) => Promise<T>
): Promise<T> {
  return prisma.$transaction(async (tx: TransactionClient) => handler(tx))
}

export async function findLeadForConversion(
  id: string,
  workspaceId: string,
  db: LeadDbClient = prisma
): Promise<LeadConversionSource | null> {
  return db.lead.findFirst({
    where: { id, workspaceId, deletedAt: null },
    select: {
      id: true,
      status: true,
      title: true,
      name: true,
      phone: true,
      email: true,
      ownerId: true,
      contactId: true,
      orgUnitId: true,
      leadSourceId: true,
      serviceTypeId: true,
      universityId: true,
      facultyId: true,
      programId: true,
      utmSource: true,
      utmMedium: true,
      utmCampaign: true,
    },
  })
}

export async function createConversionContact(
  input: {
    workspaceId: string
    name: string | null
    phone: string | null
    email: string | null
    leadSourceId: string | null
    ownerId: string
  },
  db: LeadDbClient
) {
  return db.contact.create({
    data: {
      workspaceId: input.workspaceId,
      name: input.name,
      phone: input.phone,
      email: input.email,
      leadSourceId: input.leadSourceId,
      ownerId: input.ownerId,
    },
    select: { id: true },
  })
}

export async function createDealFromLeadConversion(
  input: {
    workspaceId: string
    pipelineId: string
    stageId: string
    orgUnitId: string | null
    contactId: string | null
    leadId: string
    ownerId: string
    title: string
    currency: string
    leadSourceId: string | null
    serviceTypeId: string | null
    universityId: string | null
    facultyId: string | null
    programId: string | null
    utmSource: string | null
    utmMedium: string | null
    utmCampaign: string | null
    status: string
    boardOrder: number
    closedAt: Date | null
  },
  db: LeadDbClient
) {
  return db.deal.create({
    data: {
      workspaceId: input.workspaceId,
      pipelineId: input.pipelineId,
      stageId: input.stageId,
      orgUnitId: input.orgUnitId,
      contactId: input.contactId,
      leadId: input.leadId,
      ownerId: input.ownerId,
      title: input.title,
      currency: input.currency,
      leadSourceId: input.leadSourceId,
      serviceTypeId: input.serviceTypeId,
      universityId: input.universityId,
      facultyId: input.facultyId,
      programId: input.programId,
      utmSource: input.utmSource,
      utmMedium: input.utmMedium,
      utmCampaign: input.utmCampaign,
      status: input.status,
      boardOrder: input.boardOrder,
      closedAt: input.closedAt,
    },
    select: { id: true, pipelineId: true, stageId: true, leadSourceId: true },
  })
}

/** Lid suhbatlarini (hali bitimga bog'lanmagan) yangi bitimga bog'lash */
export async function relinkLeadConversationsToDeal(
  workspaceId: string,
  leadId: string,
  dealId: string,
  contactId: string | null,
  db: LeadDbClient
) {
  await db.conversation.updateMany({
    where: { workspaceId, leadId, dealId: null },
    data: { dealId },
  })
  if (contactId) {
    await db.conversation.updateMany({
      where: { workspaceId, leadId, contactId: null },
      data: { contactId },
    })
  }
}

export async function relinkLeadTasksToDeal(
  workspaceId: string,
  leadId: string,
  dealId: string,
  contactId: string | null,
  db: LeadDbClient
) {
  await db.task.updateMany({
    where: { leadId, workspaceId },
    data: { dealId, contactId: contactId ?? undefined },
  })
}

export async function relinkLeadNotesToDeal(
  workspaceId: string,
  leadId: string,
  dealId: string,
  contactId: string | null,
  db: LeadDbClient
) {
  await db.note.updateMany({
    where: { leadId, workspaceId },
    data: { dealId, contactId: contactId ?? undefined },
  })
}

/**
 * Konvertatsiyani atomik "band qilish": faqat hali CONVERTED bo'lmagan lid yangilanadi.
 * count !== 1 bo'lsa — lid allaqachon (parallel so'rovda) konvertatsiya qilingan.
 */
export async function claimLeadConversion(
  workspaceId: string,
  leadId: string,
  db: LeadDbClient
): Promise<number> {
  const result = await db.lead.updateMany({
    where: {
      id: leadId,
      workspaceId,
      deletedAt: null,
      status: { notIn: getWorkspaceLeadStageFilterIds(workspaceId, "CONVERTED") },
    },
    data: { status: "CONVERTED", statusChangedAt: new Date() },
  })
  return result.count
}

export async function markLeadConverted(
  workspaceId: string,
  leadId: string,
  contactId: string | null,
  ownerId: string,
  orgUnitId: string | null,
  db: LeadDbClient
) {
  await db.lead.updateMany({
    where: { id: leadId, workspaceId },
    data: { contactId, ownerId, orgUnitId },
  })
}

export async function findLeadTimeline(workspaceId: string, leadId: string, limit = 100) {
  const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.trunc(limit) : 100
  return prisma.timelineEvent.findMany({
    where: {
      workspaceId,
      entityType: "lead",
      entityId: leadId,
    },
    orderBy: { createdAt: "desc" },
    take: Math.min(safeLimit, 200),
  })
}
