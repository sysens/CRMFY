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
import { deleteLeadStage, getLeadStageErrorMessage, isOpenLeadStage } from "@/lib/server/lead-stages"
import { isClosingStatus } from "@/lib/server/services/deal/deal.enums"
import { getEffectiveDealStatus } from "@/lib/server/services/deal/stage-status"
import { pickStageMigrationTarget } from "./stage-migration"

/** Arizalar doskasi bosqichlarni qat'iy holatlar bilan tartib raqami bo'yicha juftlaydi */
export const APPLICATION_STAGES_LOCKED_MESSAGE =
  "Hujjatlar voronkasi bosqichlari ariza holatlariga bog'langan: ularni qo'shib, o'chirib yoki tartibini o'zgartirib bo'lmaydi"

export class StageDeletionBlockedError extends Error {
  readonly code = "STAGE_DELETION_BLOCKED"

  constructor(message: string) {
    super(message)
    this.name = "StageDeletionBlockedError"
  }
}

export class LastOpenStageError extends Error {
  readonly code = "STAGE_LAST_OPEN"

  constructor() {
    super("Bu voronkadagi oxirgi ochiq bosqich. Avval yangi bosqich qo'shing, so'ng buning turini o'zgartiring")
    this.name = "LastOpenStageError"
  }
}

export class StageNameTakenError extends Error {
  readonly code = "STAGE_NAME_TAKEN"

  constructor() {
    super(getLeadStageErrorMessage(new Error("lead_stage_duplicate")))
    this.name = "StageNameTakenError"
  }
}

export interface StageDeleteResult {
  deletedStageId: string
  pipelineId: string
  fallbackStageId: string | null
  movedLeadsCount: number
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

  /** Lid doskasidagi qoida: bitta voronkada ikki bir xil nomli ustun bo'lmaydi */
  async assertNameIsFree(workspaceId: string, pipelineId: string, name: string, exceptStageId?: string) {
    if (await repo.isStageNameTaken(workspaceId, pipelineId, name, exceptStageId)) throw new StageNameTakenError()
  }

  /** `data.order` — bosqichning voronkadagi o'rni (1 dan): qolgan bosqichlar ham surilib, takror raqam qolmaydi. */
  async update(id: string, workspaceId: string, data: StageUpdateInput) {
    const stageTypeGiven = data.stageType !== undefined
    const current = stageTypeGiven || data.name !== undefined ? await repo.findStageById(id, workspaceId) : null
    // Tartibdan oldin: rad etilgan so'rovdan hech narsa saqlanmaydi
    if (current && stageTypeGiven && data.stageType !== StageType.normal) {
      await this.assertNotLastOpenStage(current, workspaceId)
    }
    // Nomi o'zgarmasa tekshirilmaydi: avvaldan takror nomli bosqichning boshqa maydonlari saqlanaveradi
    if (current && data.name !== undefined && data.name !== current.name) {
      await this.assertNameIsFree(workspaceId, current.pipelineId, data.name, id)
    }
    if (data.order !== undefined) await this.moveToPosition(id, workspaceId, data.order)

    const updateData: StageUpdateMutationData = {}
    if (data.name !== undefined) updateData.name = data.name
    if (data.color !== undefined) updateData.color = data.color
    if (data.stageType !== undefined) updateData.stageType = data.stageType as StageType
    if (data.maxInactiveDays !== undefined) updateData.maxInactiveDays = data.maxInactiveDays

    const dealStageTypeChanged =
      current !== null &&
      stageTypeGiven &&
      current.pipeline.entityType === "deals" &&
      current.stageType !== data.stageType

    let stage: Awaited<ReturnType<typeof repo.updateStage>>
    let updatedDealsCount = 0
    if (dealStageTypeChanged) {
      const result = await repo.updateDealStageType(id, workspaceId, updateData)
      stage = result.stage
      updatedDealsCount = result.dealIds.length
      await this.invalidateDeals(workspaceId, result.dealIds, [stage.pipelineId])
    } else {
      stage = await repo.updateStage(id, workspaceId, updateData)
    }

    await invalidateCache(this.getCacheKey(workspaceId))

    logger.info({
      type: "business_event",
      event: "stage_updated",
      stageId: id,
      workspaceId,
    })

    return { ...stage, updatedDealsCount }
  }

  /** Ochiq bosqichi qolmagan voronkada yangi bitim yoki lid ochib bo'lmaydi */
  private async assertNotLastOpenStage(
    stage: NonNullable<Awaited<ReturnType<typeof repo.findStageById>>>,
    workspaceId: string
  ) {
    const { entityType } = stage.pipeline
    if (entityType !== "deals" && entityType !== "leads") return

    const isOpen = (item: { id: string; name: string; stageType: StageType | null }) =>
      entityType === "leads"
        ? isOpenLeadStage(item)
        : !isClosingStatus(getEffectiveDealStatus(item.stageType, item.name))
    if (!isOpen(stage)) return

    const stages = await repo.findStagesByPipeline(workspaceId, stage.pipelineId)
    if (!stages.some((item) => item.id !== stage.id && isOpen(item))) throw new LastOpenStageError()
  }

  async delete(id: string, workspaceId: string): Promise<StageDeleteResult> {
    const stage = await repo.findStageById(id, workspaceId)

    if (!stage) {
      throw new Error("Stage not found")
    }

    if (stage.pipeline.entityType === "applications") {
      throw new StageDeletionBlockedError(APPLICATION_STAGES_LOCKED_MESSAGE)
    }

    let fallbackStageId: string | null = null
    let movedLeadsCount = 0
    if (stage.pipeline.entityType === "leads") {
      // Lead.status bosqich ID'sini saqlaydi — lidlar ham ko'chirilishi shart
      const result = await deleteLeadStage({ workspaceId, stageId: id, pipelineId: stage.pipelineId }).catch(
        (error: unknown) => {
          if (error instanceof Error && error.message.startsWith("lead_stage_")) {
            throw new StageDeletionBlockedError(getLeadStageErrorMessage(error))
          }
          throw error
        }
      )
      fallbackStageId = result.fallbackStageId
      movedLeadsCount = result.movedLeadsCount
    } else {
      // Ochiq bosqichi qolmagan voronkada yangi bitim ochib bo'lmaydi
      if (
        !isClosingStatus(getEffectiveDealStatus(stage.stageType, stage.name)) &&
        !pickStageMigrationTarget(id, await repo.findStagesByPipeline(workspaceId, stage.pipelineId))
      ) {
        throw new StageDeletionBlockedError(getLeadStageErrorMessage(new Error("lead_stage_last_open")))
      }
      const activeDealsCount = await repo.deleteStageIfEmpty(id, workspaceId)
      if (activeDealsCount > 0) {
        throw new StageDeletionBlockedError(
          `Bosqichda ${activeDealsCount} ta faol bitim bor. Avval ularni boshqa bosqichga o'tkazing.`
        )
      }
    }

    await invalidateCache(this.getCacheKey(workspaceId))
    await cache.del(`kanban:${workspaceId}:${stage.pipelineId}`)

    logger.info({
      type: "business_event",
      event: "stage_deleted",
      stageId: id,
      workspaceId,
      pipelineId: stage.pipelineId,
      fallbackStageId,
      movedLeadsCount,
    })

    return { deletedStageId: id, pipelineId: stage.pipelineId, fallbackStageId, movedLeadsCount }
  }

  private async invalidateDeals(workspaceId: string, dealIds: string[], pipelineIds: string[]) {
    await invalidateEntityCache("deals", workspaceId)
    await Promise.all([
      ...pipelineIds.map((pipelineId) => cache.del(`kanban:${workspaceId}:${pipelineId}`)),
      ...dealIds.map((dealId) => invalidateDealCache(dealId, workspaceId)),
    ])
  }

  private async moveToPosition(id: string, workspaceId: string, position: number) {
    const stage = await repo.findStageById(id, workspaceId)
    if (!stage) throw new Error("Stage not found")

    const stages = await repo.findStagesByPipeline(workspaceId, stage.pipelineId)
    const orderedIds = stages.map((item) => item.id).filter((itemId) => itemId !== id)
    orderedIds.splice(Math.max(0, position - 1), 0, id)
    await this.reorder(
      workspaceId,
      stage.pipelineId,
      orderedIds.map((itemId, index) => ({ id: itemId, order: index + 1 }))
    )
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

          return {
            pipelineId: currentPipelineId,
            deletedStageId: stage.id,
            fallbackStageId: fallbackStage.id,
          }
        })
        .filter((plan): plan is {
          pipelineId: string
          deletedStageId: string
          fallbackStageId: string
        } => plan !== null)
    })

    const result = await repo.repairDeletedStageDealReferences(workspaceId, plans)

    if (result.movedDealIds.length === 0) {
      return result
    }

    await this.invalidateDeals(workspaceId, result.movedDealIds, result.affectedPipelineIds)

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
