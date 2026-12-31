import type { Prisma } from "@prisma/client"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { isClosingStatus } from "@/lib/server/services/deal/deal.enums"
import { getEffectiveDealStatus } from "@/lib/server/services/deal/stage-status"
import { TimelineEntityType, type StageType } from "@/lib/shared/prisma-enums"
import { StageFilters, StageCreateInput, StageUpdateMutationData } from "./stage.types"

interface StageMigrationRecord {
  id: string
  workspaceId: string
  pipelineId: string
  name: string
  order: number
  stageType: StageType | null
  deletedAt: Date | null
}

interface DealIdRecord {
  id: string
}

const stageMigrationSelect = {
  id: true,
  workspaceId: true,
  pipelineId: true,
  name: true,
  order: true,
  stageType: true,
  deletedAt: true,
} as const

const dealIdSelect = {
  id: true,
} as const

/** `order` takrorlangan eski voronkalarda ham ketma-ketlik har doim bir xil chiqadi */
export const STAGE_ORDER_BY: Prisma.StageOrderByWithRelationInput[] = [
  { order: "asc" },
  { createdAt: "asc" },
  { id: "asc" },
]

export async function findStages(filters: StageFilters) {
  const { workspaceId, pipelineId } = filters

  return prisma.stage.findMany({
    where: {
      workspaceId,
      deletedAt: null,
      ...(pipelineId && { pipelineId }),
    },
    orderBy: STAGE_ORDER_BY,
  })
}

export async function findStageById(id: string, workspaceId: string) {
  return prisma.stage.findFirst({
    where: { id, workspaceId, deletedAt: null },
    include: { pipeline: { select: { entityType: true } } },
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
    orderBy: STAGE_ORDER_BY,
  })
}

/** Shu voronkada shu nomli (katta-kichik harf farqisiz) boshqa bosqich bormi */
export async function isStageNameTaken(
  workspaceId: string,
  pipelineId: string,
  name: string,
  exceptStageId?: string
): Promise<boolean> {
  const stage = await prisma.stage.findFirst({
    where: {
      workspaceId,
      pipelineId,
      deletedAt: null,
      name: { equals: name, mode: "insensitive" },
      ...(exceptStageId ? { id: { not: exceptStageId } } : {}),
    },
    select: { id: true },
  })
  return Boolean(stage)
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

export async function updateStage(id: string, workspaceId: string, data: StageUpdateMutationData) {
  return prisma.stage.update({
    where: { id, workspaceId },
    data,
  })
}

/**
 * Bitim bosqichini yangilaydi va undagi faol bitimlarning status/closedAt'ini yangi turga moslaydi
 * (bitimni shu bosqichga ko'chirgandagi bilan bir xil qoida). Mavjud yopilish sanasi saqlanadi.
 */
export async function updateDealStageType(id: string, workspaceId: string, data: StageUpdateMutationData) {
  return prisma.$transaction(async (tx: TransactionClient) => {
    const stage = await tx.stage.update({ where: { id, workspaceId }, data })
    const status = getEffectiveDealStatus(stage.stageType, stage.name)
    const where = { workspaceId, stageId: id, deletedAt: null, status: { not: status } }
    const deals = await tx.deal.findMany({ where, select: dealIdSelect })

    const changes = { status, version: { increment: 1 } }
    if (isClosingStatus(status)) {
      await tx.deal.updateMany({ where: { ...where, closedAt: null }, data: { ...changes, closedAt: new Date() } })
      await tx.deal.updateMany({ where, data: changes })
    } else {
      await tx.deal.updateMany({ where, data: { ...changes, closedAt: null } })
    }
    return { stage, dealIds: deals.map((deal: DealIdRecord) => deal.id) }
  })
}

/** Faol bitimi bor bosqich o'chirilmaydi; qaytadigan qiymat — bosqichdagi faol bitimlar soni */
export async function deleteStageIfEmpty(stageId: string, workspaceId: string): Promise<number> {
  return prisma.$transaction(async (tx: TransactionClient) => {
    const activeDealsCount = await tx.deal.count({ where: { workspaceId, stageId, deletedAt: null } })
    if (activeDealsCount === 0) {
      await tx.stage.update({
        where: { id: stageId, workspaceId },
        data: { deletedAt: new Date() },
      })
    }
    return activeDealsCount
  })
}

export async function repairDeletedStageDealReferences(
  workspaceId: string,
  plans: Array<{
    pipelineId: string
    deletedStageId: string
    fallbackStageId: string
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
        // Turi bir xil bosqich: status va closedAt o'zgarmaydi
        data: {
          stageId: plan.fallbackStageId,
          stageChangedAt: repairedAt,
          version: { increment: 1 },
        },
      })
      await tx.timelineEvent.createMany({
        data: dealsToRepair.map((deal: DealIdRecord) => ({
          workspaceId,
          entityType: TimelineEntityType.deal,
          entityId: deal.id,
          type: "deal.stage_changed",
          payloadJson: {
            fromStageId: plan.deletedStageId,
            toStageId: plan.fallbackStageId,
            fromPipelineId: plan.pipelineId,
            toPipelineId: plan.pipelineId,
            via: "deleted_stage_repair",
          },
        })),
      })

      movedDealIds.push(...dealsToRepair.map((deal: DealIdRecord) => deal.id))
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
      where: { id, workspaceId, pipelineId },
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
