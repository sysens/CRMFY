import { prisma } from "../db"
import { logger } from "../logger"
import { cache } from "../cache"
import { CustomFieldEntityType, type Prisma } from "@prisma/client"

export interface DealFilters {
  workspaceId: string
  pipelineId?: string
  stageId?: string
  contactId?: string
  ownerId?: string
  status?: string
  q?: string
  leadSource?: string
  leadSourceId?: string
  page?: number
  limit?: number
}

export interface DealCreateInput {
  workspaceId: string
  title: string
  pipelineId: string
  stageId: string
  contactId?: string
  ownerId?: string
  valueCents?: number
  currency?: string
  leadSourceId?: string
  customFields?: Array<{
    fieldId: string
    value: unknown
  }>
}

const CACHE_TTL = 300

export class DealService {
  async findMany(filters: DealFilters) {
    const { workspaceId, pipelineId, stageId, contactId, ownerId, status, q, leadSource, leadSourceId, page = 1, limit = 50 } = filters
    
    const where: Prisma.DealWhereInput = {
      workspaceId,
      deletedAt: null,
      ...(pipelineId && { pipelineId }),
      ...(stageId && { stageId }),
      ...(contactId && { contactId }),
      ...(ownerId && { ownerId }),
      ...(status && { status }),
      ...(leadSource && { leadSource }),
      ...(leadSourceId && { leadSourceId }),
      ...(q && {
        OR: [
          { title: { contains: q, mode: "insensitive" } },
          { contact: { name: { contains: q, mode: "insensitive" } } },
        ],
      }),
    }

    const [deals, total] = await Promise.all([
      prisma.deal.findMany({
        where,
        include: {
          contact: { select: { id: true, name: true, email: true, phone: true } },
          owner: { select: { id: true, name: true, email: true } },
          stage: { select: { id: true, name: true, color: true } },
          pipeline: { select: { id: true, name: true } },
          leadSourceRef: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.deal.count({ where }),
    ])

    return {
      data: deals,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    }
  }

  async findById(id: string, workspaceId: string) {
    const cacheKey = `deal:${id}`
    const cached = await cache.get<typeof deal>(cacheKey)
    if (cached) return cached

    const deal = await prisma.deal.findFirst({
      where: { id, workspaceId },
      include: {
        contact: { select: { id: true, name: true, email: true, phone: true } },
        owner: { select: { id: true, name: true, email: true } },
        stage: { select: { id: true, name: true, color: true } },
        pipeline: { select: { id: true, name: true } },
        leadSourceRef: { select: { id: true, name: true } },
      },
    })

    if (deal) {
      await cache.set(cacheKey, deal, CACHE_TTL)
    }

    return deal
  }

  async create(input: DealCreateInput) {
    const { workspaceId, customFields, ...data } = input

    const stage = await prisma.stage.findFirst({
      where: { id: data.stageId, pipelineId: data.pipelineId },
    })

    if (!stage) {
      throw new Error("Stage does not belong to pipeline")
    }

    const deal = await prisma.deal.create({
      data: {
        ...data,
        workspaceId,
      },
      include: {
        contact: { select: { id: true, name: true, email: true, phone: true } },
        owner: { select: { id: true, name: true, email: true } },
        stage: { select: { id: true, name: true, color: true } },
        pipeline: { select: { id: true, name: true } },
      },
    })

    if (customFields?.length) {
      await prisma.customFieldValue.createMany({
        data: customFields.map(cf => ({
          workspaceId,
          entityType: CustomFieldEntityType.deal,
          entityId: deal.id,
          fieldId: cf.fieldId,
          valueJson: cf.value as any,
        })),
      })
    }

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

    const deal = await prisma.deal.update({
      where: { id, workspaceId },
      data: updateData,
      include: {
        contact: { select: { id: true, name: true, email: true, phone: true } },
        owner: { select: { id: true, name: true, email: true } },
        stage: { select: { id: true, name: true, color: true } },
        pipeline: { select: { id: true, name: true } },
      },
    })

    await cache.del(`deal:${id}`)

    logger.info({
      type: "business_event",
      event: "deal_updated",
      dealId: id,
      workspaceId,
    })

    return deal
  }

  async moveStage(id: string, workspaceId: string, stageId: string, position?: number) {
    const deal = await prisma.deal.findFirst({
      where: { id, workspaceId },
      include: { pipeline: true },
    })

    if (!deal) {
      throw new Error("Deal not found")
    }

    const stage = await prisma.stage.findFirst({
      where: { id: stageId, pipelineId: deal.pipelineId },
    })

    if (!stage) {
      throw new Error("Stage does not belong to pipeline")
    }

    const updated = await prisma.deal.update({
      where: { id },
      data: { stageId },
      include: {
        stage: { select: { id: true, name: true, color: true } },
      },
    })

    await cache.del(`deal:${id}`)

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
    await prisma.deal.delete({ where: { id, workspaceId } })
    await cache.del(`deal:${id}`)

    logger.info({
      type: "business_event",
      event: "deal_deleted",
      dealId: id,
      workspaceId,
    })
  }

  async getKanbanBoard(workspaceId: string, pipelineId: string) {
    const cacheKey = `kanban:${workspaceId}:${pipelineId}`
    const cached = await cache.get<typeof result>(cacheKey)
    if (cached) return cached

    const [stages, deals] = await Promise.all([
      prisma.stage.findMany({
        where: { pipelineId },
        orderBy: { order: "asc" },
      }),
      prisma.deal.findMany({
        where: { workspaceId, pipelineId, status: "OPEN" },
        include: {
          contact: { select: { id: true, name: true, email: true } },
          owner: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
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
