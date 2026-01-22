import { Prisma, Deal, CustomFieldEntityType } from "@prisma/client"
import { prisma } from "@/lib/server/db"
import { DealFilters, DealCreateInput } from "./deal.types"

// Includes needed for Deal Lists and Kanban
const DEAL_INCLUDE = {
  contact: { select: { id: true, name: true, email: true, phone: true } },
  owner: { select: { id: true, name: true, email: true } },
  stage: { select: { id: true, name: true, color: true } },
  pipeline: { select: { id: true, name: true } },
  leadSourceRef: { select: { id: true, name: true } },
}

export async function findDeals(filters: DealFilters) {
  const { workspaceId, pipelineId, stageId, contactId, ownerId, status, q, leadSource, leadSourceId, page = 1, limit = 50 } = filters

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

  const [deals, total] = await Promise.all([
    prisma.deal.findMany({
      where,
      include: DEAL_INCLUDE,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.deal.count({ where }),
  ])

  return { deals, total }
}

export async function findDealById(id: string, workspaceId: string) {
  return prisma.deal.findFirst({
    where: { id, workspaceId },
    include: DEAL_INCLUDE,
  })
}

export async function findStage(id: string, pipelineId: string) {
  return prisma.stage.findFirst({
    where: { id, pipelineId },
  })
}

export async function findStages(pipelineId: string) {
  return prisma.stage.findMany({
    where: { pipelineId },
    orderBy: { order: "asc" },
  })
}

export async function findKanbanDeals(workspaceId: string, pipelineId: string) {
  return prisma.deal.findMany({
    where: { workspaceId, pipelineId, status: "OPEN" },
    include: {
      contact: { select: { id: true, name: true, email: true } },
      owner: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "desc" },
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
    },
  })
}

export async function deleteDeal(id: string, workspaceId: string) {
  return prisma.deal.delete({ where: { id, workspaceId } })
}
