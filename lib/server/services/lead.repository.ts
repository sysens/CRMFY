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

export async function findKanbanLeads(
  workspaceId: string,
  ownerId?: string,
  pipelineId?: string | null,
  db: LeadDbClient = prisma
) {
  const hiddenLeadStatuses = Array.from(
    new Set(HIDDEN_LEAD_STATUSES.flatMap((status) => getWorkspaceLeadStageFilterIds(workspaceId, status)))
  )
  const unassignedLeadStatuses = getWorkspaceLeadStageFilterIds(workspaceId, "UNASSIGNED")
  // Owner-scope filter qo'llanganda (non-admin user) UNASSIGNED stage
  // ko'rinmaydi — bu admin ko'radigan "Saralanmaganlar" bosqichi.
  // Webhook/form orqali yaratilgan ownerId=null lidlar (per-user rejim) ko'rinadi.
  const ownerScopedStatusBlocklist = ownerId
    ? [...hiddenLeadStatuses, ...unassignedLeadStatuses]
    : hiddenLeadStatuses

  return db.lead.findMany({
    where: {
      workspaceId,
      deletedAt: null,
      status: { notIn: ownerScopedStatusBlocklist },
      ...(ownerId
        ? { OR: [{ ownerId }, { ownerId: null, status: { notIn: unassignedLeadStatuses } }] }
        : {}),
    },
    include: {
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
      tasks: {
        where: { deletedAt: null },
        select: { dueAt: true, isDone: true },
      },
      internalMessages: { select: { mentions: true } },
      deals: {
        where: {
          workspaceId,
          deletedAt: null,
          ...(pipelineId ? { pipelineId } : {}),
        },
        select: {
          stageId: true,
        },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
      _count: { select: { crmDocuments: true } },
    },
    orderBy: [{ boardOrder: "asc" }, { createdAt: "desc" }],
  })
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

export async function findContactByPhoneOrEmail(
  workspaceId: string,
  phone: string | null,
  email: string | null,
  db: LeadDbClient = prisma
) {
  const orFilters: Array<{ phone?: string; email?: string }> = []
  if (phone) {
    orFilters.push({ phone })
  }
  if (email) {
    orFilters.push({ email })
  }
  if (orFilters.length === 0) {
    return null
  }

  return db.contact.findFirst({
    where: {
      workspaceId,
      OR: orFilters,
    },
    select: { id: true },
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
    },
    select: { id: true },
  })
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

export async function markLeadConverted(
  workspaceId: string,
  leadId: string,
  contactId: string | null,
  ownerId: string,
  orgUnitId: string | null,
  db: LeadDbClient
) {
  await db.lead.update({
    where: { id: leadId, workspaceId },
    data: { status: "CONVERTED", statusChangedAt: new Date(), contactId, ownerId, orgUnitId },
  })
}

export async function findLeadTimeline(workspaceId: string, leadId: string, limit = 100) {
  return prisma.timelineEvent.findMany({
    where: {
      workspaceId,
      entityType: "lead",
      entityId: leadId,
    },
    orderBy: { createdAt: "desc" },
    take: Math.min(limit, 200),
  })
}
