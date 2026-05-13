import { Prisma } from "@prisma/client"
import type { InputJsonValue } from "@prisma/client/runtime/library"
import type { CustomFieldEntityType as CustomFieldEntityTypeValue } from "@/lib/shared/prisma-enums"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { DealFilters, DealKanbanFilters } from "./deal.types"
import { DealStatus } from "./deal.enums"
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

function buildKanbanLifecycleWhere(status?: string, showClosed?: boolean): Prisma.DealWhereInput {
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

  return {}
}

function buildKanbanDealWhere(
  filters: DealKanbanFilters,
  options: { includeCursor: boolean }
): Prisma.DealWhereInput {
  const { workspaceId, pipelineId, stageId, ownerId, branchId, status, search, cursor, showClosed } = filters

  return {
    workspaceId,
    deletedAt: null,
    stage: {
      deletedAt: null,
    },
    ...buildKanbanLifecycleWhere(status, showClosed),
    ...(pipelineId && { pipelineId }),
    ...(stageId && { stageId }),
    ...(ownerId && { ownerId }),
    ...(branchId && { branchId }),
    ...(options.includeCursor && cursor ? { id: { lt: cursor } } : {}),
    ...(search && {
      OR: [
        { title: { contains: search, mode: INSENSITIVE_MODE } },
        { contact: { is: { name: { contains: search, mode: INSENSITIVE_MODE } } } },
        { contact: { is: { email: { contains: search, mode: INSENSITIVE_MODE } } } },
      ],
    }),
  }
}

export async function findDeals(filters: DealFilters) {
  const { workspaceId, pipelineId, stageId, contactId, ownerId, status, q, leadSource, leadSourceId, limit = 50, cursor } = filters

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
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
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
    where: { id, workspaceId },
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

export async function findContact(workspaceId: string, contactId: string) {
  return prisma.contact.findFirst({
    where: { id: contactId, workspaceId },
    select: { id: true, ownerId: true },
  })
}

export async function createContact(input: {
  workspaceId: string
  name: string
  serviceTypeId: string | null
  universityId: string | null
  facultyId: string | null
  programId: string | null
}) {
  return prisma.contact.create({
    data: {
      workspaceId: input.workspaceId,
      name: input.name,
      serviceTypeId: input.serviceTypeId,
      universityId: input.universityId,
      facultyId: input.facultyId,
      programId: input.programId,
    },
    select: { id: true },
  })
}

export async function findMaxBoardOrderForStage(workspaceId: string, stageId: string) {
  const result = await prisma.deal.aggregate({
    where: {
      workspaceId,
      stageId,
      deletedAt: null,
    },
    _max: {
      boardOrder: true,
    },
  })

  return result._max.boardOrder ?? -1
}

export async function findStages(workspaceId: string, pipelineId: string) {
  return prisma.stage.findMany({
    where: { workspaceId, pipelineId, deletedAt: null },
    orderBy: { order: "asc" },
  })
}

export async function findKanbanDeals(filters: DealKanbanFilters) {
  const { limit = 50 } = filters
  const where = buildKanbanDealWhere(filters, { includeCursor: true })

  return prisma.deal.findMany({
    where,
    select: {
      id: true,
      title: true,
      valueCents: true,
      currency: true,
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
            where: { workspaceId: filters.workspaceId },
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
      tasks: {
        where: { deletedAt: null },
        select: { dueAt: true, isDone: true },
      },
      internalMessages: { select: { mentions: true } },
      _count: { select: { crmDocuments: true } },
    },
    orderBy: [{ boardOrder: "asc" }, { stageChangedAt: "desc" }, { id: "desc" }],
    take: limit + 1,
  })
}

export async function findKanbanAggregations(filters: DealKanbanFilters) {
  return prisma.deal.groupBy({
    by: ['stageId'],
    where: buildKanbanDealWhere(filters, { includeCursor: false }),
    _count: { id: true },
    _sum: { valueCents: true },
  })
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
  }
) {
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

export async function softDeleteDealCascade(workspaceId: string, dealId: string, deletedAt: Date) {
  await prisma.$transaction([
    prisma.deal.update({ where: { id: dealId }, data: { deletedAt } }),
    prisma.task.updateMany({ where: { dealId, deletedAt: null }, data: { deletedAt } }),
    prisma.note.updateMany({ where: { dealId, deletedAt: null }, data: { deletedAt } }),
  ])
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

export async function findDealExportChunk(where: Prisma.DealWhereInput, skip: number, take: number) {
  return prisma.deal.findMany({
    where,
    include: {
      pipeline: { select: { name: true } },
      stage: { select: { name: true } },
      contact: { select: { name: true, email: true } },
      owner: { select: { name: true, email: true } },
    },
    orderBy: { createdAt: "desc" },
    skip,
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

export async function createNotifications(data: Array<{
  userId: string
  workspaceId: string
  type: string
  title: string
  body: string
}>) {
  await prisma.notification.createMany({ data })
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

export async function runDealTransaction<T>(handler: (tx: TransactionClient) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx: TransactionClient) => handler(tx))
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
