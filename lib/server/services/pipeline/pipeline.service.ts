import * as repo from "./pipeline.repository"
import { PipelineFilters, PipelineCreateInput, PipelineUpdateInput, StageCreateInput } from "./pipeline.types"
import { withCache, invalidateCache, invalidateWorkspaceCache, CACHE_TTL } from "@/lib/server/cache"
import { logger } from "@/lib/server/logger"
import { type StageType } from "@/lib/shared/prisma-enums"

const DEFAULT_STAGES: ReadonlyArray<{
  name: string
  color: string
  order: number
  stageType: StageType
}> = [
  { name: "New", color: "#3b82f6", order: 1, stageType: "normal" },
  { name: "Contacted", color: "#6366f1", order: 2, stageType: "normal" },
  { name: "Qualified", color: "#a855f7", order: 3, stageType: "normal" },
  { name: "Proposal", color: "#ec4899", order: 4, stageType: "normal" },
  { name: "Negotiation", color: "#f43f5e", order: 5, stageType: "normal" },
  { name: "Closed Won", color: "#10b981", order: 6, stageType: "won" },
  { name: "Closed Lost", color: "#94a3b8", order: 7, stageType: "lost" },
] 

type PipelineUpdateMutationData = {
  name?: string
}

export class PipelineService {
  private getCacheKey(workspaceId: string) {
    return `pipelines:${workspaceId}`
  }

  async list(filters: PipelineFilters) {
    const cacheKey = this.getCacheKey(filters.workspaceId)
    
    return withCache(cacheKey, CACHE_TTL.PIPELINES, async () => {
      const pipelines = await repo.findPipelines(filters)
      return pipelines
    })
  }

  async listWithDefault(
    workspaceId: string, 
    creatorId: string, 
    creatorName: string | null, 
    workspaceName: string
  ) {
    const cacheKey = this.getCacheKey(workspaceId)
    
    return withCache(cacheKey, CACHE_TTL.PIPELINES, async () => {
      let pipelines = await repo.findPipelines({ workspaceId })

      if (pipelines.length === 0) {
        const defaultPipeline = await repo.createPipelineWithStages(
          { workspaceId, name: "Main Pipeline" },
          DEFAULT_STAGES.map((stage) => ({
            ...stage,
            creatorId,
            creatorName,
            workspaceName,
            pipelineName: "Main Pipeline",
          }))
        )
        pipelines = [defaultPipeline]
      }

      return pipelines
    })
  }

  async getById(id: string, workspaceId: string) {
    return repo.findPipelineById(id, workspaceId)
  }

  async create(data: PipelineCreateInput) {
    const pipeline = await repo.createPipeline(data)
    
    await invalidateCache(this.getCacheKey(data.workspaceId))
    await invalidateWorkspaceCache(data.workspaceId)
    
    logger.info({
      type: "business_event",
      event: "pipeline_created",
      pipelineId: pipeline.id,
      workspaceId: data.workspaceId,
    })

    return pipeline
  }

  async update(id: string, workspaceId: string, data: PipelineUpdateInput) {
    const updateData: PipelineUpdateMutationData = {}
    if (data.name !== undefined) updateData.name = data.name

    const pipeline = await repo.updatePipeline(id, workspaceId, updateData)
    
    await invalidateCache(this.getCacheKey(workspaceId))
    await invalidateWorkspaceCache(workspaceId)

    logger.info({
      type: "business_event",
      event: "pipeline_updated",
      pipelineId: id,
      workspaceId,
    })

    return pipeline
  }

  async delete(id: string, workspaceId: string) {
    await repo.softDeletePipeline(id, workspaceId)
    
    await invalidateCache(this.getCacheKey(workspaceId))
    await invalidateWorkspaceCache(workspaceId)

    logger.info({
      type: "business_event",
      event: "pipeline_deleted",
      pipelineId: id,
      workspaceId,
    })
  }

  async getStages(pipelineId: string, workspaceId: string) {
    return repo.findStagesByPipelineId(pipelineId, workspaceId)
  }

  async createStage(data: StageCreateInput) {
    const stage = await repo.createStage(data)
    
    await invalidateCache(this.getCacheKey(data.workspaceId))
    await invalidateWorkspaceCache(data.workspaceId)

    logger.info({
      type: "business_event",
      event: "stage_created",
      stageId: stage.id,
      pipelineId: data.pipelineId,
      workspaceId: data.workspaceId,
    })

    return stage
  }
}

export const pipelineService = new PipelineService()
