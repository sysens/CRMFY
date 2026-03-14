import { StageType } from "@/lib/shared/prisma-enums"
import * as repo from "./stage.repository"
import {
  StageFilters,
  StageCreateInput,
  StageUpdateInput,
  StageUpdateMutationData,
} from "./stage.types"
import { cache, invalidateCache, invalidateDealCache } from "@/lib/server/cache"
import { logger } from "@/lib/server/logger"
import { invalidateEntityCache } from "@/lib/server/db/cache"
import { getEffectiveDealStatus } from "../deal/stage-status"
import { DealStatus, isClosingStatus } from "../deal/deal.enums"
import { pickStageMigrationTarget } from "./stage-migration"

export class StageDeletionBlockedError extends Error {
  readonly code = "STAGE_DELETION_BLOCKED"

  constructor(message: string) {
    super(message)
    this.name = "StageDeletionBlockedError"
  }
}

export interface StageDeleteResult {
  deletedStageId: string
  pipelineId: string
  fallbackStageId: string | null
  movedDealsCount: number
}

export interface StageRepairResult {
  movedDealIds: string[]
  affectedPipelineIds: string[]
}

export class StageService {
  private getCacheKey(workspaceId: string) {
    return `pipelines:${workspaceId}`
  }

  async list(filters: StageFilters) {
    return repo.findStages(filters)
  }

  async getById(id: string, workspaceId: string) {
    return repo.findStageById(id, workspaceId)
  }

  async create(data: StageCreateInput) {
    const stage = await repo.createStage(data)
    
    await invalidateCache(this.getCacheKey(data.workspaceId))

    logger.info({
      type: "business_event",
      event: "stage_created",
      stageId: stage.id,
      pipelineId: data.pipelineId,
      workspaceId: data.workspaceId,
    })

    return stage
  }

  async update(id: string, workspaceId: string, data: StageUpdateInput) {
    const updateData: StageUpdateMutationData = {}
    if (data.name !== undefined) updateData.name = data.name
    if (data.color !== undefined) updateData.color = data.color
    if (data.order !== undefined) updateData.order = data.order
    if (data.stageType !== undefined) updateData.stageType = data.stageType as StageType
    if (data.maxInactiveDays !== undefined) updateData.maxInactiveDays = data.maxInactiveDays

    const stage = await repo.updateStage(id, workspaceId, updateData)
    
    await invalidateCache(this.getCacheKey(workspaceId))

    logger.info({
      type: "business_event",
      event: "stage_updated",
      stageId: id,
      workspaceId,
    })

    return stage
  }

  async delete(id: string, workspaceId: string) {
    const stage = await repo.findStageById(id, workspaceId)

    if (!stage) {
      throw new Error("Stage not found")
    }

    const pipelineStages = await repo.findStagesByPipeline(workspaceId, stage.pipelineId, true)
    const fallbackStage = pickStageMigrationTarget(stage.id, pipelineStages)
    const affectedDealsCount = await repo.countActiveDealsByStage(id, workspaceId)

    if (affectedDealsCount > 0 && fallbackStage === null) {
      throw new StageDeletionBlockedError(
        "Bosqichdagi bitimlarni ko'chirish uchun shu voronkada kamida bitta faol bosqich qolishi kerak."
      )
    }

    const deletedAt = new Date()

    const movedDealIds = await repo.executeStageDeletion({
      stageId: id,
      workspaceId,
      deletedAt,
      fallbackStageId: fallbackStage?.id ?? null,
      fallbackStatus:
        fallbackStage === null
          ? null
          : getEffectiveDealStatus(fallbackStage.stageType, fallbackStage.name),
      closeMovedDeals:
        fallbackStage === null
          ? false
          : isClosingStatus(getEffectiveDealStatus(fallbackStage.stageType, fallbackStage.name)),
    }).then((result) => result.movedDealIds)

    await invalidateCache(this.getCacheKey(workspaceId))
    await invalidateEntityCache("deals", workspaceId)
    await cache.del(`kanban:${workspaceId}:${stage.pipelineId}`)
    await Promise.all(
      movedDealIds.map((dealId: string) => invalidateDealCache(dealId, workspaceId))
    )

    logger.info({
      type: "business_event",
      event: "stage_deleted",
      stageId: id,
      workspaceId,
      pipelineId: stage.pipelineId,
      fallbackStageId: fallbackStage?.id ?? null,
      movedDealsCount: movedDealIds.length,
    })

    return {
      deletedStageId: id,
      pipelineId: stage.pipelineId,
      fallbackStageId: fallbackStage?.id ?? null,
      movedDealsCount: movedDealIds.length,
    } satisfies StageDeleteResult
  }

  async reorder(workspaceId: string, pipelineId: string, stageOrders: { id: string; order: number }[]) {
    await repo.reorderStages(workspaceId, pipelineId, stageOrders)
    
    await invalidateCache(this.getCacheKey(workspaceId))

    logger.info({
      type: "business_event",
      event: "stages_reordered",
      pipelineId,
      workspaceId,
      count: stageOrders.length,
    })
  }

  async getNextOrder(pipelineId: string, workspaceId: string) {
    const maxOrder = await repo.getMaxOrder(pipelineId, workspaceId)
    return maxOrder + 1
  }

  async repairDeletedStageReferences(workspaceId: string, pipelineId?: string): Promise<StageRepairResult> {
    const deletedStages = await repo.findDeletedStagesWithActiveDeals(workspaceId, pipelineId)

    const pipelineIds =
      pipelineId !== undefined
        ? [pipelineId]
        : [...new Set(deletedStages.map((stage: (typeof deletedStages)[number]) => stage.pipelineId))]

    if (pipelineIds.length === 0) {
      return { movedDealIds: [], affectedPipelineIds: [] }
    }

    const pipelineStages = await Promise.all(
      pipelineIds.map(async (currentPipelineId) => ({
        pipelineId: currentPipelineId,
        stages: await repo.findStagesByPipeline(workspaceId, currentPipelineId, true),
      }))
    )

    const plans = pipelineStages.flatMap(({ pipelineId: currentPipelineId, stages }) => {
      return deletedStages
        .filter((stage: (typeof deletedStages)[number]) => stage.pipelineId === currentPipelineId)
        .map((stage: (typeof deletedStages)[number]) => {
          const fallbackStage = pickStageMigrationTarget(stage.id, stages)
          if (fallbackStage === null) {
            return null
          }

          const fallbackStatus = getEffectiveDealStatus(fallbackStage.stageType, fallbackStage.name)
          return {
            pipelineId: currentPipelineId,
            deletedStageId: stage.id,
            fallbackStageId: fallbackStage.id,
            fallbackStatus,
            closeMovedDeals: isClosingStatus(fallbackStatus),
          }
        })
        .filter((plan): plan is {
          pipelineId: string
          deletedStageId: string
          fallbackStageId: string
          fallbackStatus: DealStatus
          closeMovedDeals: boolean
        } => plan !== null)
    })

    const result = await repo.repairDeletedStageDealReferences(workspaceId, plans)

    if (result.movedDealIds.length === 0) {
      return result
    }

    await invalidateEntityCache("deals", workspaceId)
    await Promise.all([
      ...result.affectedPipelineIds.map((currentPipelineId: string) =>
        cache.del(`kanban:${workspaceId}:${currentPipelineId}`)
      ),
      ...result.movedDealIds.map((dealId: string) => invalidateDealCache(dealId, workspaceId)),
    ])

    logger.info({
      type: "business_event",
      event: "deleted_stage_deals_repaired",
      workspaceId,
      pipelineId: pipelineId ?? null,
      movedDealsCount: result.movedDealIds.length,
      affectedPipelineIds: result.affectedPipelineIds,
    })

    return result
  }
}

export const stageService = new StageService()
