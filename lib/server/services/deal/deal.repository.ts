import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/server/db"
import { DealFilters, DealKanbanFilters } from "./deal.types"
import { DealStatus } from "./deal.enums"
import { buildClosedStageWhere } from "./stage-status"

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

export async function findDeals(filters: DealFilters) {
  const { workspaceId, pipelineId, stageId, contactId, ownerId, status, q, leadSource, leadSourceId, limit = 50, cursor } = filters

  const where: Prisma.DealWhereInput = {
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
        { title: { contains: q, mode: "insensitive" } },
        { contact: { name: { contains: q, mode: "insensitive" } } },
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
  const { workspaceId, pipelineId, stageId, ownerId, branchId, search, cursor, limit = 50, showClosed } = filters

  const openDealsFilter: Prisma.DealWhereInput = showClosed
    ? {}
    : {
        NOT: {
          OR: [
            { status: { in: [DealStatus.WON, DealStatus.LOST] } },
            { stage: buildClosedStageWhere() },
          ],
        },
      }

  const where: Prisma.DealWhereInput = {
    workspaceId,
    deletedAt: null,
    stage: {
      deletedAt: null,
    },
    ...openDealsFilter,
    ...(pipelineId && { pipelineId }),
    ...(stageId && { stageId }),
    ...(ownerId && { ownerId }),
    ...(branchId && { branchId }),
    ...(cursor && { id: { lt: cursor } }),
    ...(search && {
      OR: [
        { title: { contains: search, mode: "insensitive" } },
        { contact: { name: { contains: search, mode: "insensitive" } } },
        { contact: { email: { contains: search, mode: "insensitive" } } },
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

export async function createDeal(data: Prisma.DealUncheckedCreateInput) {
  return prisma.deal.create({
    data,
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

export async function createCustomFieldValues(data: Prisma.CustomFieldValueCreateManyInput[]) {
  return prisma.customFieldValue.createMany({ data })
}

export async function updateDeal(id: string, workspaceId: string, data: Prisma.DealUncheckedUpdateInput) {
  return prisma.deal.update({
    where: { id, workspaceId },
    data,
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
  data: Prisma.DealUncheckedUpdateManyInput
) {
  return prisma.deal.updateMany({
    where: { 
      id: { in: dealIds }, 
      workspaceId,
      deletedAt: null,
    },
    data,
  })
}

export async function findDealsForExport(workspaceId: string, filters: {
  pipelineId?: string
  stageId?: string
  status?: string
  ownerId?: string
  leadSourceId?: string
}) {
  const where: Prisma.DealWhereInput = {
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
