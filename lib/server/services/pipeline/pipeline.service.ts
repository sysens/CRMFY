import * as repo from "./pipeline.repository"
import {
  PipelineFilters,
  PipelineCreateInput,
  PipelineCreator,
  PipelineUpdateInput,
  StageCreateInput,
  type PipelineEntityType,
} from "./pipeline.types"
import { withCache, invalidateCache, invalidateWorkspaceCache, CACHE_TTL } from "@/lib/server/cache"
import { isDefaultLeadStageId } from "@/lib/server/lead-stages"
import { logger } from "@/lib/server/logger"
import { type StageType } from "@/lib/shared/prisma-enums"
import { orgStructureService } from "@/lib/server/services/org-structure"
import { APPLICATION_WORKFLOW_STAGE_DEFINITIONS } from "@/lib/shared/application-workflow"
import { getIndustryPreset, isModuleEnabled, type WorkspaceModuleKey } from "@/lib/shared/workspace-modules"
import { getWorkspaceSettings } from "@/lib/server/workspace-settings"
import { buildIndustryStages } from "@/lib/server/workspace-provisioning"

export class PipelineDeletionBlockedError extends Error {
  readonly code: "PIPELINE_HAS_ACTIVE_DEALS" | "PIPELINE_HAS_LEADS"

  constructor(readonly activeDealsCount: number, readonly leadsCount = 0) {
    super(
      activeDealsCount > 0
        ? `Voronkada ${activeDealsCount} ta faol bitim bor. Avval ularni boshqa voronkaga o'tkazing yoki o'chiring.`
        : `Voronkada ${leadsCount} ta lid bor. Avval ularni boshqa voronkaga o'tkazing yoki o'chiring.`
    )
    this.code = activeDealsCount > 0 ? "PIPELINE_HAS_ACTIVE_DEALS" : "PIPELINE_HAS_LEADS"
    this.name = "PipelineDeletionBlockedError"
  }
}

/**
 * Faqat API'dan yangi voronka entityType'siz yaratilganda ishlatiladi (nomi "Lidlar"/"Call Center"
 * bo'lsa lid voronkasi). Saqlangandan keyin nom bo'yicha taxmin QILINMAYDI.
 * Faqat butun so'z: "Liderlar" yoki "Validatsiya" lid voronkasi emas.
 */
export function inferPipelineEntityType(name: string): PipelineEntityType {
  const scope = name.trim().toLocaleLowerCase("uz-UZ")
  const hasDealKeyword = /(sotuv|sales|bitim|deal)/.test(scope)
  if (/(hujjat|document)/.test(scope) && !hasDealKeyword) return "applications"
  if (/call ?center/.test(scope) && !hasDealKeyword) return "leads"
  if (/\b(lid(lar\w*|i)?|leads?)\b/.test(scope) && !hasDealKeyword) return "leads"
  return "deals"
}

const DEFAULT_DEPARTMENT_PIPELINES: ReadonlyArray<{
  departmentNames: readonly string[]
  pipelineName: string
  entityType: PipelineEntityType
  /** Faqat shu modul yoqilgan workspace'larda avtomatik yaratiladi */
  requiredModule?: WorkspaceModuleKey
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
    entityType: "leads",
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
    entityType: "deals",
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
    entityType: "applications",
    requiredModule: "education",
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
  entityType?: PipelineEntityType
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
      const snapshot = await orgStructureService.listSnapshot(workspaceId)
      const settings = await getWorkspaceSettings(workspaceId).catch(() => null)
      const creator: PipelineCreator = { creatorId, creatorName, workspaceName }

      return repo.withDefaultPipelinesLock(workspaceId, async (tx) => {
        for (const defaultPipeline of DEFAULT_DEPARTMENT_PIPELINES) {
          if (
            defaultPipeline.requiredModule &&
            !isModuleEnabled(settings?.enabledModules, defaultPipeline.requiredModule)
          ) {
            continue
          }

          const department = snapshot.flatUnits.find(
            (unit) =>
              unit.type === "DEPARTMENT" &&
              defaultPipeline.departmentNames.includes(normalizeName(unit.name))
          )

          if (!department) {
            continue
          }

          // Bir marta yaratiladi: admin o'chirgan yoki boshqa bo'limga o'tkazgan voronka qaytib kelmaydi
          const alreadyCreated = await repo.wasDefaultPipelineCreated(
            {
              workspaceId,
              orgUnitId: department.id,
              departmentId: department.compatibility.departmentId,
              name: defaultPipeline.pipelineName,
              entityType: defaultPipeline.entityType,
            },
            tx
          )

          if (alreadyCreated) {
            continue
          }

          await repo.createPipelineWithStages(
            {
              workspaceId,
              departmentId: department.compatibility.departmentId,
              orgUnitId: department.id,
              name: defaultPipeline.pipelineName,
              entityType: defaultPipeline.entityType,
            },
            defaultPipeline.stages.map((stage) => ({
              ...stage,
              ...creator,
              pipelineName: defaultPipeline.pipelineName,
            })),
            tx
          )
        }

        const pipelines = await repo.findPipelines({ workspaceId }, tx)
        if (pipelines.some((pipeline) => (pipeline.entityType ?? "deals") === "deals")) {
          return pipelines
        }

        // Bitimlar voronkasi umuman bo'lmasa (faqat lid/hujjat voronkalari bo'lsa ham) — standartini yaratamiz
        const preset = getIndustryPreset(settings?.industry)
        await repo.createPipelineWithStages(
          { workspaceId, departmentId: null, name: preset.pipelineName, entityType: "deals" },
          buildIndustryStages(preset).map((stage) => ({
            ...stage,
            ...creator,
            pipelineName: preset.pipelineName,
          })),
          tx
        )
        return repo.findPipelines({ workspaceId }, tx)
      })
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

  async create(data: PipelineCreateInput, creator: PipelineCreator) {
    const scope = await this.normalizeScope(data.workspaceId, {
      departmentId: data.departmentId,
      orgUnitId: data.orgUnitId,
    })
    const entityType = data.entityType ?? inferPipelineEntityType(data.name)
    // Lid va hujjat doskalari standart ustunlarga tayanadi — ular birinchi kundanoq haqiqiy qator bo'lsin
    const seedStages =
      entityType === "deals"
        ? []
        : DEFAULT_DEPARTMENT_PIPELINES.find((defaults) => defaults.entityType === entityType)?.stages ?? []
    const pipeline = await repo.createPipelineWithStages(
      {
        ...data,
        entityType,
        departmentId: scope.departmentId,
        orgUnitId: scope.orgUnitId,
      },
      seedStages.map((stage) => ({ ...stage, ...creator, pipelineName: data.name }))
    )
    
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
    if (data.entityType !== undefined) updateData.entityType = data.entityType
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

  async countActiveDeals(id: string, workspaceId: string) {
    return repo.countActiveDealsInPipeline(id, workspaceId)
  }

  /**
   * Lidning voronkasi yo'q, faqat status = bosqich ID. Standart bosqichlar (NEW, ...) boshqa
   * lid voronkalarida ham ko'rinadi, shuning uchun faqat shu voronkaning o'z bosqichlari sanaladi.
   */
  async countLeads(id: string, workspaceId: string) {
    const stages = await repo.findStagesByPipelineId(id, workspaceId)
    return repo.countLeadsInStages(
      workspaceId,
      stages.map((stage) => stage.id).filter((stageId) => !isDefaultLeadStageId(stageId))
    )
  }

  async delete(id: string, workspaceId: string) {
    // Faol bitimlari bor voronkani o'chirib bo'lmaydi (aks holda bitimlar yetim qoladi,
    // trash purge'dan keyin esa FK sababli purge ham to'xtaydi)
    const activeDealsCount = await repo.countActiveDealsInPipeline(id, workspaceId)
    if (activeDealsCount > 0) {
      throw new PipelineDeletionBlockedError(activeDealsCount)
    }

    const leadsCount = await this.countLeads(id, workspaceId)
    if (leadsCount > 0) {
      throw new PipelineDeletionBlockedError(0, leadsCount)
    }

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
