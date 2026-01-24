import { Prisma, StageType } from "@prisma/client"
import * as repo from "./stage.repository"
import { StageFilters, StageCreateInput, StageUpdateInput } from "./stage.types"
import { invalidateCache } from "@/lib/server/cache"
import { logger } from "@/lib/server/logger"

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
    const updateData: Prisma.StageUpdateInput = {}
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
    await repo.softDeleteStage(id, workspaceId)
    
    await invalidateCache(this.getCacheKey(workspaceId))

    logger.info({
      type: "business_event",
      event: "stage_deleted",
      stageId: id,
      workspaceId,
    })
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
}

export const stageService = new StageService()
