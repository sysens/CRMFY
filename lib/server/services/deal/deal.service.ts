import { Prisma, Deal, CustomFieldEntityType } from "@prisma/client"
import * as repo from "./deal.repository"
import { DealFilters, DealCreateInput, CachedDeal, CachedKanbanBoard } from "./deal.types"
import { logger } from "@/lib/server/logger"
import { cache } from "@/lib/server/cache"
import { cachedQuery, getCacheKey, CACHE_STRATEGIES, invalidateEntityCache } from "@/lib/server/db/cache"

const CACHE_TTL = 300

export class DealService {
  async findMany(filters: DealFilters) {
    const { workspaceId, page = 1, limit = 50, pipelineId, stageId, contactId, ownerId, status, q, cursor } = filters

    const shouldCache = !q && !contactId && !ownerId && !status && page === 1 && !cursor
    const cacheKey = getCacheKey("deals", workspaceId, `list:${pipelineId || 'all'}:${stageId || 'all'}:${page}:${limit}`)

    const fetchData = async () => {
      return repo.findDeals(filters)
    }

    const { deals, total, nextCursor, hasMore } = shouldCache
      ? await cachedQuery(cacheKey, fetchData, {
          ttl: CACHE_STRATEGIES.deals.ttl,
          tags: [`deals:${workspaceId}`]
        })
      : await fetchData()

    return {
      data: deals,
      pagination: {
        page: cursor ? 1 : page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        nextCursor,
        hasMore,
      },
    }
  }

  async findById(id: string, workspaceId: string) {
    const cacheKey = `deal:${id}`
    const cached = await cache.get<CachedDeal>(cacheKey)
    if (cached) return cached

    const deal = await repo.findDealById(id, workspaceId)

    if (deal) {
      await cache.set(cacheKey, deal, CACHE_TTL)
    }

    return deal
  }

  async create(input: DealCreateInput) {
    const { workspaceId, customFields, ...data } = input

    const stage = await repo.findStage(data.stageId, data.pipelineId)

    if (!stage) {
      throw new Error("Stage does not belong to pipeline")
    }

    const deal = await repo.createDeal({
      ...data,
      workspaceId,
    })

      if (customFields?.length) {
        await repo.createCustomFieldValues(customFields.map(cf => ({
          workspaceId,
          entityType: CustomFieldEntityType.deal,
          entityId: deal.id,
          fieldId: cf.fieldId,
          valueJson: cf.value as Prisma.InputJsonValue,
        })))
      }

    await invalidateEntityCache("deals", workspaceId)
    await cache.del(`kanban:${workspaceId}:${data.pipelineId}`)

    logger.info({
      type: "business_event",
      event: "deal_created",
      dealId: deal.id,
      workspaceId,
      pipelineId: data.pipelineId,
    })

    return deal
  }

  async update(id: string, workspaceId: string, data: Partial<DealCreateInput>) {
    const { customFields, ...updateData } = data

    const deal = await repo.updateDeal(id, workspaceId, updateData)

    await cache.del(`deal:${id}`)
    await invalidateEntityCache("deals", workspaceId)

    logger.info({
      type: "business_event",
      event: "deal_updated",
      dealId: id,
      workspaceId,
    })

    return deal
  }

  async moveStage(id: string, workspaceId: string, stageId: string, position?: number) {
    const deal = await this.findById(id, workspaceId)

    if (!deal) {
      throw new Error("Deal not found")
    }

    const stage = await repo.findStage(stageId, deal.pipelineId)

    if (!stage) {
      throw new Error("Stage does not belong to pipeline")
    }

    const updated = await repo.updateDeal(id, workspaceId, { stageId })

    await cache.del(`deal:${id}`)
    await invalidateEntityCache("deals", workspaceId)
    await cache.del(`kanban:${workspaceId}:${deal.pipelineId}`)

    logger.info({
      type: "business_event",
      event: "deal_stage_changed",
      dealId: id,
      workspaceId,
      fromStageId: deal.stageId,
      toStageId: stageId,
    })

    return updated
  }

  async delete(id: string, workspaceId: string) {
    const deal = await this.findById(id, workspaceId)
    await repo.deleteDeal(id, workspaceId)
    await cache.del(`deal:${id}`)
    await invalidateEntityCache("deals", workspaceId)
    if (deal) {
      await cache.del(`kanban:${workspaceId}:${deal.pipelineId}`)
    }

    logger.info({
      type: "business_event",
      event: "deal_deleted",
      dealId: id,
      workspaceId,
    })
  }

  async getKanbanBoard(workspaceId: string, pipelineId: string) {
    const cacheKey = `kanban:${workspaceId}:${pipelineId}`
    const cached = await cache.get<CachedKanbanBoard>(cacheKey)
    if (cached) return cached

    const [stages, deals] = await Promise.all([
      repo.findStages(pipelineId),
      repo.findKanbanDeals(workspaceId, pipelineId),
    ])

    const dealsByStage = new Map<string, typeof deals>()
    for (const stage of stages) {
      dealsByStage.set(stage.id, [])
    }
    for (const deal of deals) {
      const stageDeals = dealsByStage.get(deal.stageId) || []
      stageDeals.push(deal)
      dealsByStage.set(deal.stageId, stageDeals)
    }

    const result = stages.map(stage => ({
      ...stage,
      deals: dealsByStage.get(stage.id) || [],
    }))

    await cache.set(cacheKey, result, 60)

    return result
  }
}

export const dealService = new DealService()
