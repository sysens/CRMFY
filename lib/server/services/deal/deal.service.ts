import type { InputJsonValue } from "@prisma/client/runtime/library"
import { CustomFieldEntityType, TimelineEntityType } from "@/lib/shared/prisma-enums"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import * as repo from "./deal.repository"
import { DealFilters, DealCreateInput, CachedDeal, DealBulkUpdateInput, DealExportFilters, ExportedDeal, DealKanbanFilters } from "./deal.types"
import { logger } from "@/lib/server/logger"
import { cache, invalidateDealCache } from "@/lib/server/cache"
import { cachedQuery, getCacheKey, CACHE_STRATEGIES, invalidateEntityCache } from "@/lib/server/db/cache"
import { emitEvent, recordTimelineEvent } from "@/lib/server/events"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { DealStatus, isClosingStatus } from "@/lib/server/services/deal/deal.enums"
import { getEffectiveDealStatus } from "@/lib/server/services/deal/stage-status"

const CACHE_TTL = 300

type DealCreateMutationData = Omit<DealCreateInput, "customFields"> & {
  workspaceId: string
  boardOrder: number
  status: string
  closedAt?: Date
}

type DealUpdateMutationData = Partial<Omit<DealCreateInput, "workspaceId" | "customFields">> & {
  status?: string
  boardOrder?: number
  closedAt?: Date | null
  stageChangedAt?: Date
}

type DealBulkUpdateMutationData = {
  stageId?: string
  ownerId?: string | null
  status?: string
  stageChangedAt?: Date
}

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

    const stageType = (stage as { stageType?: string }).stageType ?? null
    const stageName = (stage as { name?: string }).name ?? null
    const initialStatus = getEffectiveDealStatus(stageType, stageName)
    const nextBoardOrder = (await repo.findMaxBoardOrderForStage(workspaceId, data.stageId)) + 1

    const createData: DealCreateMutationData = {
      ...data,
      workspaceId,
      boardOrder: nextBoardOrder,
      status: initialStatus,
      ...(isClosingStatus(initialStatus) ? { closedAt: new Date() } : {}),
    }

    const deal = await prisma.$transaction(async (tx: TransactionClient) => {
      const newDeal = await tx.deal.create({
        data: createData,
        include: {
          contact: { select: { id: true, name: true, email: true, phone: true } },
          owner: { select: { id: true, name: true, email: true } },
          stage: { select: { id: true, name: true, color: true } },
          pipeline: { select: { id: true, name: true } },
        },
      })

      if (customFields?.length) {
        await tx.customFieldValue.createMany({
          data: customFields.map((fieldValue) => ({
            workspaceId,
            entityType: CustomFieldEntityType.deal,
            entityId: newDeal.id,
            fieldId: fieldValue.fieldId,
            valueJson: fieldValue.value as InputJsonValue,
          })),
        })
      }

      return newDeal
    })

    await invalidateEntityCache("deals", workspaceId)
    await cache.del(`kanban:${workspaceId}:${data.pipelineId}`)
    await invalidateDealCache(deal.id, workspaceId)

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
    const updateData: Partial<DealCreateInput> = { ...data }
    delete updateData.customFields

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

  async moveStage(id: string, workspaceId: string, stageId: string, userId: string, position?: number) {
    const deal = await this.findById(id, workspaceId)

    if (!deal) {
      throw new Error("Deal not found")
    }

    const stage = await repo.findStage(stageId, deal.pipelineId)

    if (!stage) {
      throw new Error("Stage does not belong to pipeline")
    }

    // Determine new status from stage type (normal/won/lost)
    const targetStatus = getEffectiveDealStatus(
      (stage as { stageType?: string }).stageType ?? null,
      (stage as { name?: string }).name ?? null
    )
    const currentStatus =
      typeof deal.status === "string"
        ? (deal.status as DealStatus)
        : undefined
    const statusChanged = !currentStatus || currentStatus !== targetStatus

    const nextBoardOrder =
      typeof position === "number" && Number.isInteger(position) && position >= 0
        ? position
        : (await repo.findMaxBoardOrderForStage(workspaceId, stageId)) + 1

    const updateData: DealUpdateMutationData = {
      stageId,
      stageChangedAt: new Date(),
      boardOrder: nextBoardOrder,
    }

    if (statusChanged) {
      updateData.status = targetStatus
      // Moving into closing status → set closedAt. Moving back to open → reset closedAt.
      if (isClosingStatus(targetStatus)) {
        updateData.closedAt = new Date()
      } else if (currentStatus && isClosingStatus(currentStatus)) {
        updateData.closedAt = null
      }
    }

    const updated = await repo.updateDeal(id, workspaceId, updateData)

    await invalidateDealCache(id, workspaceId)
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

    await createAuditLog({
      action: AuditAction.UPDATE,
      entityType: "deal",
      entityId: id,
      userId,
      workspaceId,
      payload: {
        action: "move_stage",
        fromStageId: deal.stageId,
        toStageId: stageId,
        fromPipelineId: deal.pipelineId,
        toPipelineId: stage.pipelineId,
      }
    })

    await recordTimelineEvent({
      workspaceId,
      entityType: TimelineEntityType.deal,
      entityId: id,
      type: "deal.stage_changed",
      payload: {
        fromStageId: deal.stageId,
        toStageId: stageId,
        fromPipelineId: deal.pipelineId,
        toPipelineId: stage.pipelineId,
      },
    })

    await emitEvent({
      name: "deal.stage_changed",
      workspaceId,
      entityType: TimelineEntityType.deal,
      entityId: id,
      payload: {
        fromStageId: deal.stageId,
        toStageId: stageId,
        fromPipelineId: deal.pipelineId,
        toPipelineId: stage.pipelineId,
      },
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

  async getKanbanBoard(filters: DealKanbanFilters) {
    const { workspaceId, pipelineId, limit = 50 } = filters

    // Kanban board juda interaktiv bo'lgani uchun bu yerda cache ishlatmaymiz.
    // Har safar eng so'nggi ma'lumotni DB dan olamiz, aks holda stage o'zgarishlari
    // vaqtincha "orqaga qaytib ketishi" mumkin.
    const fetchBoard = async () => {
      const [stages, deals, aggregations] = await Promise.all([
        pipelineId ? repo.findStages(pipelineId) : Promise.resolve([]),
        repo.findKanbanDeals(filters),
        repo.findKanbanAggregations(workspaceId, pipelineId)
      ])
      return { stages, deals, aggregations }
    }

    const { stages, deals, aggregations } = await fetchBoard()

    const dealsByStage = new Map<string, typeof deals>()
    for (const stage of stages) {
      dealsByStage.set(stage.id, [])
    }
    for (const deal of deals) {
      const stageDeals = dealsByStage.get(deal.stageId) || []
      stageDeals.push(deal)
      dealsByStage.set(deal.stageId, stageDeals)
    }

    const stageStats = new Map<string, { count: number; totalValue: number }>()
    for (const agg of aggregations) {
      stageStats.set(agg.stageId, {
        count: agg._count.id,
        totalValue: Number(agg._sum.valueCents) || 0,
      })
    }

    const result = stages.map((stage: (typeof stages)[number]) => {
      const stats = stageStats.get(stage.id) || { count: 0, totalValue: 0 }
      return {
        ...stage,
        deals: dealsByStage.get(stage.id) || [],
        totalDeals: stats.count,
        totalValue: stats.totalValue,
      }
    })

    const hasMore = deals.length > limit
    const nextCursor = hasMore ? deals[limit - 1]?.id : null

    return { 
      columns: result,
      hasMore,
      nextCursor
    }
  }

  async bulkUpdate(workspaceId: string, dealIds: string[], data: DealBulkUpdateInput) {
    if (dealIds.length === 0) {
      return { count: 0 }
    }

    const updateData: DealBulkUpdateMutationData = {}
    if (data.stageId !== undefined) {
      updateData.stageId = data.stageId
      updateData.stageChangedAt = new Date()
    }
    if (data.ownerId !== undefined) updateData.ownerId = data.ownerId
    if (data.status !== undefined) updateData.status = data.status

    const result = await repo.bulkUpdateDeals(workspaceId, dealIds, updateData)

    await invalidateEntityCache("deals", workspaceId)
    
    for (const dealId of dealIds) {
      await cache.del(`deal:${dealId}`)
    }

    logger.info({
      type: "business_event",
      event: "deals_bulk_updated",
      workspaceId,
      dealCount: result.count,
      changes: data,
    })

    return result
  }

  async export(workspaceId: string, filters: DealExportFilters): Promise<ExportedDeal[]> {
    const deals = await repo.findDealsForExport(workspaceId, {
      pipelineId: filters.pipelineId,
      stageId: filters.stageId,
      status: filters.status,
      ownerId: filters.ownerId,
      leadSourceId: filters.leadSourceId,
    })

    return deals.map((deal: (typeof deals)[number]) => ({
      id: deal.id,
      title: deal.title,
      value: deal.valueCents / 100,
      currency: deal.currency,
      status: deal.status,
      stageName: deal.stage?.name || "",
      pipelineName: deal.pipeline?.name || "",
      contactName: deal.contact?.name || null,
      contactEmail: deal.contact?.email || null,
      contactPhone: deal.contact?.phone || null,
      ownerName: deal.owner?.name || null,
      ownerEmail: deal.owner?.email || null,
      leadSource: deal.leadSourceRef?.name || deal.leadSource || null,
      createdAt: deal.createdAt.toISOString(),
      updatedAt: (deal.stageChangedAt || deal.createdAt).toISOString(),
    }))
  }
}

export const dealService = new DealService()
