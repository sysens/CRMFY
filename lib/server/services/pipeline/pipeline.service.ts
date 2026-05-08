import * as repo from "./pipeline.repository"
import { PipelineFilters, PipelineCreateInput, PipelineUpdateInput, StageCreateInput } from "./pipeline.types"
import { withCache, invalidateCache, invalidateWorkspaceCache, CACHE_TTL } from "@/lib/server/cache"
import { logger } from "@/lib/server/logger"
import { type StageType } from "@/lib/shared/prisma-enums"
import { orgStructureService } from "@/lib/server/services/org-structure"
import { APPLICATION_WORKFLOW_STAGE_DEFINITIONS } from "@/lib/shared/application-workflow"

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

const DEFAULT_DEPARTMENT_PIPELINES: ReadonlyArray<{
  departmentNames: readonly string[]
  pipelineName: string
  stages: ReadonlyArray<{
    name: string
    color: string
    order: number
    stageType: StageType
  }>
}> = [
  {
    departmentNames: ["call center", "callcenter"],
    pipelineName: "Call Center voronkasi",
    stages: [
      { name: "Yangi lid", color: "#0ea5e9", order: 1, stageType: "normal" },
      { name: "Aloqa qilindi", color: "#6366f1", order: 2, stageType: "normal" },
      { name: "Bitimga o'tdi", color: "#10b981", order: 3, stageType: "won" },
      { name: "Keraksiz", color: "#94a3b8", order: 4, stageType: "lost" },
    ],
  },
  {
    departmentNames: ["sotuv", "sotuv bo'limi", "sales"],
    pipelineName: "Sotuv voronkasi",
    stages: [
      { name: "Yangi bitim", color: "#0ea5e9", order: 1, stageType: "normal" },
      { name: "Aloqa", color: "#6366f1", order: 2, stageType: "normal" },
      { name: "Taklif", color: "#f59e0b", order: 3, stageType: "normal" },
      { name: "Muzokara", color: "#ec4899", order: 4, stageType: "normal" },
      { name: "Yutildi", color: "#10b981", order: 5, stageType: "won" },
      { name: "Yutqazildi", color: "#94a3b8", order: 6, stageType: "lost" },
    ],
  },
  {
    departmentNames: ["hujjat", "hujjatlar", "documents", "document"],
    pipelineName: "Hujjatlar voronkasi",
    stages: APPLICATION_WORKFLOW_STAGE_DEFINITIONS.map((stage, index) => ({
      name: stage.name,
      color: stage.color,
      order: index + 1,
      stageType: stage.stageType,
    })),
  },
]

type PipelineUpdateMutationData = {
  name?: string
  departmentId?: string | null
  orgUnitId?: string | null
}

function normalizeName(value: string): string {
  return value.trim().toLocaleLowerCase("uz-UZ").replace(/\s+/g, " ")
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
      const snapshot = await orgStructureService.listSnapshot(workspaceId)

      for (const defaultPipeline of DEFAULT_DEPARTMENT_PIPELINES) {
        const department = snapshot.flatUnits.find(
          (unit) =>
            unit.type === "DEPARTMENT" &&
            defaultPipeline.departmentNames.includes(normalizeName(unit.name))
        )

        if (!department) {
          continue
        }

        const hasPipelineForDepartment = pipelines.some(
          (pipeline) =>
            pipeline.orgUnitId === department.id ||
            (
              Boolean(department.compatibility.departmentId) &&
              pipeline.departmentId === department.compatibility.departmentId
            )
        )

        if (hasPipelineForDepartment) {
          continue
        }

        const created = await repo.createPipelineWithStages(
          {
            workspaceId,
            departmentId: department.compatibility.departmentId,
            orgUnitId: department.id,
            name: defaultPipeline.pipelineName,
          },
          defaultPipeline.stages.map((stage) => ({
            ...stage,
            creatorId,
            creatorName,
            workspaceName,
            pipelineName: defaultPipeline.pipelineName,
          }))
        )

        pipelines = [...pipelines, created]
      }

      if (pipelines.length === 0) {
        const defaultPipeline = await repo.createPipelineWithStages(
          { workspaceId, departmentId: null, name: "Main Pipeline" },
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

  async normalizeScope(workspaceId: string, input: { departmentId?: string | null; orgUnitId?: string | null }) {
    if (input.orgUnitId) {
      const orgUnit = await orgStructureService.getById(workspaceId, input.orgUnitId)
      if (!orgUnit) {
        throw new Error("Org unit topilmadi")
      }

      return {
        departmentId: orgUnit.compatibility.departmentId,
        orgUnitId: orgUnit.id,
      }
    }

    if (input.departmentId) {
      const departmentExists = await repo.departmentExists(workspaceId, input.departmentId)
      if (!departmentExists) {
        throw new Error("Bo'lim topilmadi")
      }

      const orgUnitId = await orgStructureService.resolveMembershipOrgUnitId(workspaceId, null, input.departmentId)
      return {
        departmentId: input.departmentId,
        orgUnitId,
      }
    }

    const rootOrgUnitId = await orgStructureService.getWorkspaceRootOrgUnitId(workspaceId)
    return {
      departmentId: null,
      orgUnitId: rootOrgUnitId,
    }
  }

  async create(data: PipelineCreateInput) {
    const scope = await this.normalizeScope(data.workspaceId, {
      departmentId: data.departmentId,
      orgUnitId: data.orgUnitId,
    })
    const pipeline = await repo.createPipeline({
      ...data,
      departmentId: scope.departmentId,
      orgUnitId: scope.orgUnitId,
    })
    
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
    if (data.departmentId !== undefined || data.orgUnitId !== undefined) {
      const scope = await this.normalizeScope(workspaceId, {
        departmentId: data.departmentId,
        orgUnitId: data.orgUnitId,
      })
      updateData.departmentId = scope.departmentId
      updateData.orgUnitId = scope.orgUnitId
    }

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

  async departmentExists(workspaceId: string, departmentId: string) {
    return repo.departmentExists(workspaceId, departmentId)
  }

  async orgUnitExists(workspaceId: string, orgUnitId: string) {
    return repo.orgUnitExists(workspaceId, orgUnitId)
  }

  async getNextStageOrder(workspaceId: string, pipelineId: string) {
    return repo.getNextStageOrder(workspaceId, pipelineId)
  }

  async buildScopeLookup(workspaceId: string, pipelines: { departmentId: string | null; orgUnitId: string | null }[]) {
    const departmentIds = [...new Set(pipelines.map((p) => p.departmentId).filter((id): id is string => Boolean(id)))]
    const orgUnitIds = [...new Set(pipelines.map((p) => p.orgUnitId).filter((id): id is string => Boolean(id)))]
    return repo.buildScopeLookup(workspaceId, departmentIds, orgUnitIds)
  }
}

export const pipelineService = new PipelineService()
