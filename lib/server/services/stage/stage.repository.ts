import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { StageFilters, StageCreateInput } from "./stage.types"

const stageMigrationSelect = {
  id: true,
  workspaceId: true,
  pipelineId: true,
  name: true,
  order: true,
  stageType: true,
  deletedAt: true,
} satisfies Prisma.StageSelect

type StageMigrationRecord = Prisma.StageGetPayload<{ select: typeof stageMigrationSelect }>

const dealIdSelect = {
  id: true,
} satisfies Prisma.DealSelect

type DealIdRecord = Prisma.DealGetPayload<{ select: typeof dealIdSelect }>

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

export async function findStagesByPipeline(
  workspaceId: string,
  pipelineId: string,
  includeDeleted = false
): Promise<StageMigrationRecord[]> {
  return prisma.stage.findMany({
    where: {
      workspaceId,
      pipelineId,
      ...(includeDeleted ? {} : { deletedAt: null }),
    },
    select: stageMigrationSelect,
    orderBy: [{ order: "asc" }, { createdAt: "asc" }],
  })
}

export async function countActiveDealsByStage(stageId: string, workspaceId: string): Promise<number> {
  return prisma.deal.count({
    where: {
      workspaceId,
      stageId,
      deletedAt: null,
    },
  })
}

export async function findDeletedStagesWithActiveDeals(
  workspaceId: string,
  pipelineId?: string
): Promise<StageMigrationRecord[]> {
  return prisma.stage.findMany({
    where: {
      workspaceId,
      deletedAt: { not: null },
      ...(pipelineId ? { pipelineId } : {}),
      deals: {
        some: {
          deletedAt: null,
        },
      },
    },
    select: stageMigrationSelect,
    orderBy: [{ pipelineId: "asc" }, { order: "asc" }, { createdAt: "asc" }],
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

export async function executeStageDeletion(input: {
  stageId: string
  workspaceId: string
  deletedAt: Date
  fallbackStageId: string | null
  fallbackStatus: string | null
  closeMovedDeals: boolean
}): Promise<{ movedDealIds: string[] }> {
  return prisma.$transaction(async (tx: TransactionClient) => {
    const movedDeals: DealIdRecord[] =
      input.fallbackStageId === null
        ? []
        : await tx.deal.findMany({
            where: {
              workspaceId: input.workspaceId,
              stageId: input.stageId,
              deletedAt: null,
            },
            select: dealIdSelect,
          })

    if (input.fallbackStageId !== null && input.fallbackStatus !== null && movedDeals.length > 0) {
      await tx.deal.updateMany({
        where: {
          workspaceId: input.workspaceId,
          stageId: input.stageId,
          deletedAt: null,
        },
        data: {
          stageId: input.fallbackStageId,
          stageChangedAt: input.deletedAt,
          status: input.fallbackStatus,
          closedAt: input.closeMovedDeals ? input.deletedAt : null,
        },
      })
    }

    await tx.stage.update({
      where: { id: input.stageId, workspaceId: input.workspaceId },
      data: { deletedAt: input.deletedAt },
    })

    return {
      movedDealIds: movedDeals.map((deal) => deal.id),
    }
  })
}

export async function repairDeletedStageDealReferences(
  workspaceId: string,
  plans: Array<{
    pipelineId: string
    deletedStageId: string
    fallbackStageId: string
    fallbackStatus: string
    closeMovedDeals: boolean
  }>
): Promise<{ movedDealIds: string[]; affectedPipelineIds: string[] }> {
  if (plans.length === 0) {
    return { movedDealIds: [], affectedPipelineIds: [] }
  }

  return prisma.$transaction(async (tx: TransactionClient) => {
    const movedDealIds: string[] = []
    const affectedPipelineIds = new Set<string>()
    const repairedAt = new Date()

    for (const plan of plans) {
      const dealsToRepair = await tx.deal.findMany({
        where: {
          workspaceId,
          stageId: plan.deletedStageId,
          deletedAt: null,
        },
        select: dealIdSelect,
      })

      if (dealsToRepair.length === 0) {
        continue
      }

      await tx.deal.updateMany({
        where: {
          workspaceId,
          stageId: plan.deletedStageId,
          deletedAt: null,
        },
        data: {
          stageId: plan.fallbackStageId,
          stageChangedAt: repairedAt,
          status: plan.fallbackStatus,
          closedAt: plan.closeMovedDeals ? repairedAt : null,
        },
      })

      movedDealIds.push(...dealsToRepair.map((deal) => deal.id))
      affectedPipelineIds.add(plan.pipelineId)
    }

    return {
      movedDealIds,
      affectedPipelineIds: [...affectedPipelineIds],
    }
  })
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
