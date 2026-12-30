import type { InputJsonValue } from "@prisma/client/runtime/client"
import { CustomFieldEntityType, TimelineEntityType } from "@/lib/shared/prisma-enums"
import * as repo from "./deal.repository"
import { DealFilters, DealCreateInput, DealBulkUpdateInput, DealExportFilters, ExportedDeal, DealKanbanFilters } from "./deal.types"
import { logger } from "@/lib/server/logger"
import { cache, invalidateDealCache } from "@/lib/server/cache"
import { cachedQuery, getCacheKey, CACHE_STRATEGIES, invalidateEntityCache } from "@/lib/server/db/cache"
import { emitEvent, recordTimelineEvent } from "@/lib/server/events"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { broadcastRealtime } from "@/lib/server/realtime"
import { BOARD_TOP_ORDER, DealStatus, StageType, isClosingStatus } from "@/lib/server/services/deal/deal.enums"
import { getEffectiveDealStatus, getEffectiveStageType } from "@/lib/server/services/deal/stage-status"
import { orgStructureService } from "@/lib/server/services/org-structure"

const KANBAN_DEFAULT_LIMIT = 50
const KANBAN_MAX_LIMIT = 100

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

/**
 * Bitim mutatsiyasidan keyin barcha tegishli keshlarni tozalash va ochiq turgan doskalarga xabar berish.
 * (Eski `deal:${id}` kaliti — lib/server/cache.ts invalidateDealCache orqali ham tozalanadi.)
 */
export async function invalidateDealCaches(
  workspaceId: string,
  dealIds: readonly string[],
  pipelineIds: readonly (string | null | undefined)[] = []
): Promise<void> {
  const uniquePipelineIds = [...new Set(pipelineIds.filter((id): id is string => Boolean(id)))]
  await Promise.all([
    invalidateEntityCache("deals", workspaceId),
    ...dealIds.map((dealId) => invalidateDealCache(dealId, workspaceId)),
    ...uniquePipelineIds.map((pipelineId) => cache.del(`kanban:${workspaceId}:${pipelineId}`)),
  ])

  // Javob realtime yetkazilishini kutmaydi; xatoni broadcastRealtime o'zi loglaydi.
  // Mijoz doskani qayta o'qiydi, shuning uchun ommaviy amalda ham bitta xabar yetadi.
  void broadcastRealtime(workspaceId, {
    type: "deal.updated",
    payload: { dealId: dealIds[0] ?? null, sourceTs: Date.now() },
  })
}

function clampKanbanLimit(limit: number | undefined): number {
  if (typeof limit !== "number" || !Number.isFinite(limit) || limit <= 0) return KANBAN_DEFAULT_LIMIT
  return Math.min(Math.trunc(limit), KANBAN_MAX_LIMIT)
}

export class DealService {
  async findMany(filters: DealFilters) {
    const { workspaceId, page = 1, limit = 50, pipelineId, stageId, contactId, ownerId, status, q, cursor, leadSource, leadSourceId } = filters

    const shouldCache = !q && !contactId && !ownerId && !status && page === 1 && !cursor
    // Kesh kaliti BARCHA filtrlarni o'z ichiga oladi (leadSource/leadSourceId ham)
    const cacheKey = getCacheKey(
      "deals",
      workspaceId,
      `list:${pipelineId || "all"}:${stageId || "all"}:${leadSource || "all"}:${leadSourceId || "all"}:${page}:${limit}`
    )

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

  /**
   * Har doim DB'dan yangi o'qiladi (kesh yo'q): bu natija ruxsat tekshiruvlari (ownerId)
   * va moveStage uchun ishlatiladi — eskirgan kesh noto'g'ri ruxsat qaroriga olib kelardi.
   * Soft-delete qilingan bitimlar qaytarilmaydi.
   */
  async findById(id: string, workspaceId: string) {
    return repo.findDealById(id, workspaceId)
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

    const createData: DealCreateMutationData = {
      ...data,
      workspaceId,
      boardOrder: BOARD_TOP_ORDER,
      status: initialStatus,
      ...(isClosingStatus(initialStatus) ? { closedAt: new Date() } : {}),
    }

    const deal = await repo.createDealWithCustomFields(
      createData,
      (customFields ?? []).map((fieldValue) => ({
        workspaceId,
        entityType: CustomFieldEntityType.deal,
        fieldId: fieldValue.fieldId,
        valueJson: fieldValue.value as InputJsonValue,
      }))
    )

    await invalidateDealCaches(workspaceId, [deal.id], [data.pipelineId])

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

    await invalidateDealCaches(workspaceId, [id], [deal.pipelineId, data.pipelineId])

    logger.info({
      type: "business_event",
      event: "deal_updated",
      dealId: id,
      workspaceId,
    })

    return deal
  }

  /** `afterDealId` — ustunda bevosita tepada turadigan karta; berilmasa bitim ustun boshiga tushadi. */
  async moveStage(id: string, workspaceId: string, stageId: string, userId: string, afterDealId?: string | null) {
    // Har doim yangi (keshsiz) o'qish
    const deal = await repo.findDealById(id, workspaceId)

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

    const updateData: DealUpdateMutationData = {
      stageId,
      orgUnitId: stage.pipeline?.orgUnitId ?? await orgStructureService.getWorkspaceRootOrgUnitId(workspaceId),
      stageChangedAt: new Date(),
      boardOrder: await repo.openBoardSlotAfter(workspaceId, stageId, afterDealId),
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

    await invalidateDealCaches(workspaceId, [id], [deal.pipelineId])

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
        dealId: id,
        fromStageId: deal.stageId,
        toStageId: stageId,
        fromPipelineId: deal.pipelineId,
        toPipelineId: stage.pipelineId,
        actorUserId: userId,
      },
    })

    // Bosqich holatni ham o'zgartirsa, "holat o'zgardi" robotlari tahrir oynasidagi kabi ishlaydi
    if (statusChanged) {
      await emitEvent({
        name: "deal.field_changed",
        workspaceId,
        entityType: TimelineEntityType.deal,
        entityId: id,
        payload: {
          dealId: id,
          field: "status",
          from: deal.status,
          to: targetStatus,
          actorUserId: userId,
          via: "manual",
        },
      })
    }

    return updated
  }

  async delete(id: string, workspaceId: string) {
    const deal = await this.findById(id, workspaceId)
    await repo.deleteDeal(id, workspaceId)
    await invalidateDealCaches(workspaceId, [id], [deal?.pipelineId])

    logger.info({
      type: "business_event",
      event: "deal_deleted",
      dealId: id,
      workspaceId,
    })
  }

  /**
   * Kanban: har bir ustun (bosqich) alohida sahifalanadi (`limit` — ustun boshiga).
   * `cursor` + `stageId` berilsa — faqat shu ustunning keyingi sahifasi qaytariladi.
   * Ustun sanog'i/summasi server tomonida (filtrlar bilan) hisoblanadi.
   */
  async getKanbanBoard(filters: DealKanbanFilters) {
    const { workspaceId, pipelineId, stageId, cursor, showClosed, status } = filters
    const limit = clampKanbanLimit(filters.limit)

    // Kanban board juda interaktiv bo'lgani uchun bu yerda cache ishlatmaymiz.
    const where = repo.buildDealBoardWhere(filters)
    const stages = pipelineId ? await repo.findStages(workspaceId, pipelineId) : []

    const isLoadMore = Boolean(cursor && stageId)
    const columnStages = isLoadMore ? stages.filter((stage) => stage.id === stageId) : stages
    const closedCardsHidden = !showClosed && status !== DealStatus.WON && status !== DealStatus.LOST

    const closedStageIds = columnStages
      .filter((stage) => getEffectiveStageType(stage.stageType, stage.name) !== StageType.NORMAL)
      .map((stage) => stage.id)
    const stagesToQuery = columnStages.filter((stage) => {
      if (stageId && stage.id !== stageId) return false
      return !closedCardsHidden || !closedStageIds.includes(stage.id)
    })
    // Kartalari yashirilgan ustun ham haqiqiy sonini ko'rsatadi, aks holda u bo'sh bo'lib ko'rinadi
    const countHiddenClosed = closedCardsHidden && status !== DealStatus.OPEN && closedStageIds.length > 0

    const [pages, openAggregations, closedAggregations, overdueCounts] = await Promise.all([
      Promise.all(
        stagesToQuery.map(async (stage) => ({
          stageId: stage.id,
          deals: await repo.findKanbanStageDeals({
            where,
            workspaceId,
            stageId: stage.id,
            limit,
            cursor: isLoadMore ? cursor : null,
          }),
        }))
      ),
      repo.findKanbanAggregations(where),
      countHiddenClosed
        ? repo.findKanbanAggregations({
            AND: [repo.buildDealBoardWhere({ ...filters, showClosed: true }), { stageId: { in: closedStageIds } }],
          })
        : [],
      repo.findKanbanOverdueCounts(where),
    ])

    const pageByStage = new Map(pages.map((page) => [page.stageId, page.deals]))
    const visibleDealIds = pages.flatMap((page) => page.deals.slice(0, limit).map((deal) => deal.id))
    const taskStats = await repo.findDealTaskStats(workspaceId, visibleDealIds)

    const stageStats = new Map<string, { count: number; totalValue: number; totalsByCurrency: Record<string, number> }>()
    for (const agg of [...openAggregations, ...closedAggregations]) {
      const entry = stageStats.get(agg.stageId) ?? { count: 0, totalValue: 0, totalsByCurrency: {} }
      const sum = Number(agg._sum.valueCents) || 0
      entry.count += agg._count._all
      entry.totalValue += sum
      entry.totalsByCurrency[agg.currency] = (entry.totalsByCurrency[agg.currency] ?? 0) + sum
      stageStats.set(agg.stageId, entry)
    }

    const columns = columnStages.map((stage) => {
      const page = pageByStage.get(stage.id) ?? []
      const hasMore = page.length > limit
      const deals = (hasMore ? page.slice(0, limit) : page).map((deal) => {
        const stats = taskStats.get(deal.id) ?? { total: 0, completed: 0, overdue: 0 }
        const { _count: counts, ...rest } = deal
        return {
          ...rest,
          _count: { crmDocuments: counts.crmDocuments },
          totalTaskCount: stats.total,
          completedTaskCount: stats.completed,
          overdueTaskCount: stats.overdue,
          mentionCount: counts.internalMessages,
          crmDocumentsCount: counts.crmDocuments,
        }
      })
      const stats = stageStats.get(stage.id) ?? { count: 0, totalValue: 0, totalsByCurrency: {} }

      return {
        ...stage,
        deals,
        totalDeals: stats.count,
        totalValue: stats.totalValue,
        totalsByCurrency: stats.totalsByCurrency,
        overdueDeals: overdueCounts.get(stage.id) ?? 0,
        hasMore,
        nextCursor: hasMore ? deals[deals.length - 1]?.id ?? null : null,
      }
    })

    return {
      columns,
      hasMore: columns.some((column) => column.hasMore),
      nextCursor: null,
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

    await invalidateDealCaches(workspaceId, dealIds)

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
