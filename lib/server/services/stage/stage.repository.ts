import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/server/db"
import { StageFilters, StageCreateInput, StageUpdateInput } from "./stage.types"

export async function findStages(filters: StageFilters) {
  const { workspaceId, pipelineId } = filters

  return prisma.stage.findMany({
    where: { 
      workspaceId, 
      deletedAt: null,
      ...(pipelineId && { pipelineId }),
    },
    orderBy: { order: "asc" },
  })
}

export async function findStageById(id: string, workspaceId: string) {
  return prisma.stage.findFirst({
    where: { id, workspaceId, deletedAt: null },
  })
}

export async function createStage(data: StageCreateInput) {
  const DEFAULT_COLOR = "#3B82F6"
  
  return prisma.stage.create({
    data: {
      workspaceId: data.workspaceId,
      pipelineId: data.pipelineId,
      name: data.name,
      color: data.color || DEFAULT_COLOR,
      order: data.order,
      stageType: data.stageType,
      maxInactiveDays: data.maxInactiveDays ?? 0,
      creatorId: data.creatorId,
      creatorName: data.creatorName,
      workspaceName: data.workspaceName,
      pipelineName: data.pipelineName,
    },
  })
}

export async function updateStage(id: string, workspaceId: string, data: Prisma.StageUpdateInput) {
  return prisma.stage.update({
    where: { id, workspaceId },
    data,
  })
}

export async function softDeleteStage(id: string, workspaceId: string) {
  const now = new Date()
  return prisma.$transaction([
    prisma.stage.update({
      where: { id, workspaceId },
      data: { deletedAt: now },
    }),
    prisma.deal.updateMany({
      where: { stageId: id, deletedAt: null },
      data: { deletedAt: now },
    }),
  ])
}

export async function reorderStages(workspaceId: string, pipelineId: string, stageOrders: { id: string; order: number }[]) {
  const updates = stageOrders.map(({ id, order }) =>
    prisma.stage.update({
      where: { id, workspaceId },
      data: { order },
    })
  )
  return prisma.$transaction(updates)
}

export async function getMaxOrder(pipelineId: string, workspaceId: string) {
  const result = await prisma.stage.aggregate({
    where: { pipelineId, workspaceId, deletedAt: null },
    _max: { order: true },
  })
  return result._max.order ?? 0
}
