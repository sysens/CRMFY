import type { Prisma } from "@prisma/client"

import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { getWorkspaceLeadStageFilterIds } from "@/lib/server/lead-stages"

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
  utmSource: string | null
  utmMedium: string | null
  utmCampaign: string | null
}

export async function findNextLeadBoardOrder(
  workspaceId: string,
  status: string,
  db: LeadDbClient = prisma
): Promise<number> {
  const result = await db.lead.aggregate({
    where: {
      workspaceId,
      status,
      deletedAt: null,
    },
    _max: {
      boardOrder: true,
    },
  })

  return (result._max.boardOrder ?? -1) + 1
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
    ...(q
      ? {
          OR: [
            { title: { contains: q, mode: INSENSITIVE_MODE } },
            { name: { contains: q, mode: INSENSITIVE_MODE } },
            { email: { contains: q, mode: INSENSITIVE_MODE } },
            { phone: { contains: q, mode: INSENSITIVE_MODE } },
          ],
        }
      : {}),
  }

  const take = limit + 1
  const [leads, total] = await Promise.all([
    prisma.lead.findMany({
      where,
      include: leadListInclude,
      orderBy: [{ boardOrder: "asc" }, { createdAt: "desc" }, { id: "desc" }],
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
    select: { status: true },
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
  /** Voronkada faol bitimlar bo'lsa — lid bitim bosqichi bo'yicha joylanadi (eski xatti-harakat) */
  useDealMapping: boolean
}

export interface LeadKanbanColumnQuery extends LeadKanbanScope {
  columnId: string
  /** Ustunga tushadigan status kalitlari (normallashtirilgan, legacy fallback bilan) */
  statusKeys: readonly string[]
  limit: number
  cursor?: string | null
}

const KANBAN_LEAD_ORDER_BY: Prisma.LeadOrderByWithRelationInput[] = [
  { boardOrder: "asc" },
  { createdAt: "desc" },
  { id: "desc" },
]

function expandLeadStatusKeys(workspaceId: string, keys: readonly string[]): string[] {
  return Array.from(new Set(keys.flatMap((key) => getWorkspaceLeadStageFilterIds(workspaceId, key))))
}

function buildKanbanScopeWhere(scope: LeadKanbanScope): Prisma.LeadWhereInput {
  const hiddenLeadStatuses = Array.from(
    new Set(HIDDEN_LEAD_STATUSES.flatMap((status) => getWorkspaceLeadStageFilterIds(scope.workspaceId, status)))
  )
  const unassignedLeadStatuses = getWorkspaceLeadStageFilterIds(scope.workspaceId, "UNASSIGNED")
  // Owner-scope qo'llanganda (non-admin) UNASSIGNED ("Saralanmaganlar") ko'rinmaydi;
  // webhook/form orqali yaratilgan egasiz lidlar (per-user rejim) ko'rinadi.
  const blocklist = scope.ownerId ? [...hiddenLeadStatuses, ...unassignedLeadStatuses] : hiddenLeadStatuses

  return {
    workspaceId: scope.workspaceId,
    deletedAt: null,
    status: { notIn: blocklist },
    ...(scope.ownerId ? { OR: [{ ownerId: scope.ownerId }, { ownerId: null }] } : {}),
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

  return {
    ...buildKanbanScopeWhere(query),
    AND: [columnCondition],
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
        internalMessages: { where: { mentions: { isEmpty: false } } },
      },
    },
  } satisfies Prisma.LeadInclude
}

export async function findKanbanColumnLeads(query: LeadKanbanColumnQuery, db: LeadDbClient = prisma) {
  return db.lead.findMany({
    where: buildKanbanColumnWhere(query),
    include: kanbanLeadInclude(query.workspaceId, query.pipelineId),
    orderBy: KANBAN_LEAD_ORDER_BY,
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

export async function pipelineHasActiveDeals(workspaceId: string, pipelineId: string, db: LeadDbClient = prisma) {
  const deal = await db.deal.findFirst({
    where: { workspaceId, pipelineId, deletedAt: null },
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

export async function findLeadAccessRows(workspaceId: string, ids: string[], db: LeadDbClient = prisma) {
  return db.lead.findMany({
    where: { workspaceId, id: { in: ids }, deletedAt: null },
    select: { id: true, ownerId: true, status: true, boardOrder: true },
  })
}

/**
 * Ustun ichidagi tartib: faqat boardOrder. Yuklangan kartalar [start, start+N) ga joylanadi,
 * shu ustundagi (statuslar to'plami) qolgan lidlar N ga suriladi — o'zaro tartibi saqlanadi.
 */
export async function reorderLeadsInColumn(params: {
  workspaceId: string
  statusKeys: readonly string[]
  orderedIds: string[]
}): Promise<number> {
  const { workspaceId, orderedIds } = params

  return prisma.$transaction(async (tx: TransactionClient) => {
    const rows = await tx.lead.findMany({
      where: { workspaceId, deletedAt: null, id: { in: orderedIds } },
      select: { id: true, status: true, boardOrder: true },
    })
    if (rows.length !== orderedIds.length) {
      throw new Error("lead_reorder_mismatch")
    }

    const columnStatuses = Array.from(
      new Set([...expandLeadStatusKeys(workspaceId, params.statusKeys), ...rows.map((row) => row.status)])
    )
    const start = Math.max(0, Math.min(...rows.map((row) => row.boardOrder)))
    const span = orderedIds.length

    await tx.lead.updateMany({
      where: {
        workspaceId,
        deletedAt: null,
        status: { in: columnStatuses },
        id: { notIn: orderedIds },
        boardOrder: { gte: start },
      },
      data: { boardOrder: { increment: span } },
    })

    for (const [index, id] of orderedIds.entries()) {
      await tx.lead.updateMany({
        where: { id, workspaceId, deletedAt: null },
        data: { boardOrder: start + index },
      })
    }

    return orderedIds.length
  }, { timeout: 20_000 })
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
    leadSourceId: string | null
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
      leadSourceId: input.leadSourceId,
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

export async function findMaxDealBoardOrderForStage(workspaceId: string, stageId: string, db: LeadDbClient) {
  const result = await db.deal.aggregate({
    where: { workspaceId, stageId, deletedAt: null },
    _max: { boardOrder: true },
  })
  return result._max.boardOrder ?? -1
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
