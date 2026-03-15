import type { InputJsonValue } from "@prisma/client/runtime/library"
import type { CustomFieldEntityType as CustomFieldEntityTypeValue } from "@/lib/shared/prisma-enums"
import { prisma } from "@/lib/server/db"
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

type DealWriteData = {
  title?: string
  pipelineId?: string
  stageId?: string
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

export async function findStage(id: string, pipelineId: string) {
  return prisma.stage.findFirst({
    where: { id, pipelineId, deletedAt: null },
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

export async function findStages(pipelineId: string) {
  return prisma.stage.findMany({
    where: { pipelineId, deletedAt: null },
    orderBy: { order: "asc" },
  })
}

export async function findKanbanDeals(filters: DealKanbanFilters) {
  const { workspaceId, pipelineId, stageId, ownerId, branchId, status, search, cursor, limit = 50, showClosed } = filters

  const lifecycleWhere =
    status === DealStatus.WON
      ? {
          OR: [
            { status: DealStatus.WON },
            { stage: buildWonStageWhere() },
          ],
        }
      : status === DealStatus.LOST
        ? {
            OR: [
              { status: DealStatus.LOST },
              { stage: buildLostStageWhere() },
            ],
          }
        : status === "open" || !showClosed
          ? {
              NOT: {
                OR: [
                  { status: { in: [DealStatus.WON, DealStatus.LOST] } },
                  { stage: buildClosedStageWhere() },
                ],
              },
            }
          : {}

  const where = {
    workspaceId,
    deletedAt: null,
    stage: {
      deletedAt: null,
    },
    ...lifecycleWhere,
    ...(pipelineId && { pipelineId }),
    ...(stageId && { stageId }),
    ...(ownerId && { ownerId }),
    ...(branchId && { branchId }),
    ...(cursor && { id: { lt: cursor } }),
    ...(search && {
      OR: [
        { title: { contains: search, mode: INSENSITIVE_MODE } },
        { contact: { is: { name: { contains: search, mode: INSENSITIVE_MODE } } } },
        { contact: { is: { email: { contains: search, mode: INSENSITIVE_MODE } } } },
      ],
    }),
  }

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
      contact: { select: { id: true, name: true, email: true, phone: true } },
      owner: { select: { id: true, name: true, email: true } },
      stage: { select: { id: true, name: true, color: true, pipelineId: true } },
      serviceType: { select: { id: true, key: true, name: true } },
      university: { select: { id: true, name: true } },
      faculty: { select: { id: true, name: true } },
      program: { select: { id: true, name: true, degree: true } },
      _count: { select: { tasks: { where: { isDone: false } } } },
    },
    orderBy: [{ boardOrder: "asc" }, { stageChangedAt: "desc" }, { id: "desc" }],
    take: limit + 1,
  })
}

export async function findKanbanAggregations(workspaceId: string, pipelineId?: string) {
  return prisma.deal.groupBy({
    by: ['stageId'],
    where: {
      workspaceId,
      deletedAt: null,
      stage: {
        deletedAt: null,
        ...(pipelineId ? { pipelineId } : {}),
      },
    },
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

export async function createCustomFieldValues(data: CustomFieldValueCreateManyData) {
  return prisma.customFieldValue.createMany({ data })
}

export async function updateDeal(id: string, workspaceId: string, data: DealUpdateData) {
  const updateData = {
    ...(typeof data.title !== "undefined" ? { title: data.title } : {}),
    ...(typeof data.pipelineId !== "undefined" ? { pipelineId: data.pipelineId } : {}),
    ...(typeof data.stageId !== "undefined" ? { stageId: data.stageId } : {}),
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

export async function deleteDeal(id: string, workspaceId: string) {
  return prisma.deal.delete({ where: { id, workspaceId } })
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
