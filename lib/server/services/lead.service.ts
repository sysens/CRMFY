/**
 * Lead Service
 *
 * Bu service barcha lead operatsiyalarini o'z ichiga oladi:
 * - Lead CRUD operations
 * - Kanban board data
 * - Status management
 */

import { prisma } from "../db"
import { logger } from "../logger"
import { getLeadStageFilterIds, listLeadStages, normalizeLeadStageId } from "../lead-stages"

/** Lead status definitions for kanban board */
export const LEAD_STATUSES = [
  { id: "NEW", name: "Yangi", color: "#3b82f6" },
  { id: "CONTACTED", name: "Bog'lanildi", color: "#f59e0b" },
  { id: "CONVERTED", name: "Bitimga o'tdi", color: "#8b5cf6" },
  { id: "JUNK", name: "Keraksiz", color: "#ef4444" },
] as const

function mapLeadStatus<T extends { status: string }>(lead: T): T {
  const normalizedStatus = normalizeLeadStageId(lead.status)
  if (!normalizedStatus || normalizedStatus === lead.status) {
    return lead
  }

  return {
    ...lead,
    status: normalizedStatus,
  }
}

export interface LeadFilters {
  workspaceId: string
  q?: string
  status?: string
  leadSourceId?: string
  ownerId?: string
  page?: number
  limit?: number
  cursor?: string | null
}

const HIDDEN_LEAD_STATUSES = ["CONVERTED", "QUALIFIED"] as const
const INSENSITIVE_MODE = "insensitive" as const

export interface LeadCreateInput {
  workspaceId: string
  contactId?: string | null
  title?: string | null
  firstName?: string | null
  lastName?: string | null
  name?: string | null
  phone?: string | null
  email?: string | null
  serviceTypeId?: string | null
  universityId?: string | null
  facultyId?: string | null
  programId?: string | null
  leadSourceId?: string
  ownerId: string
  status?: string
  boardOrder?: number
}

export interface LeadUpdateInput {
  contactId?: string | null
  title?: string | null
  firstName?: string | null
  lastName?: string | null
  name?: string | null
  phone?: string | null
  email?: string | null
  serviceTypeId?: string | null
  universityId?: string | null
  facultyId?: string | null
  programId?: string | null
  leadSourceId?: string | null
  ownerId?: string
  status?: string
  boardOrder?: number
}

type DbClient = import("@prisma/client").Prisma.TransactionClient | typeof prisma

interface LeadTextSearchClause {
  contains: string
  mode: "insensitive"
}

interface LeadStatusFilter {
  in?: string[]
  notIn?: string[]
}

interface LeadWhereClause {
  workspaceId: string
  deletedAt: null
  status?: LeadStatusFilter
  leadSourceId?: string
  ownerId?: string
  OR?: Array<{
    title?: LeadTextSearchClause
    name?: LeadTextSearchClause
    email?: LeadTextSearchClause
    phone?: LeadTextSearchClause
  }>
}

interface LeadUpdateMutationData {
  contactId?: string | null
  title?: string | null
  firstName?: string | null
  lastName?: string | null
  name?: string | null
  phone?: string | null
  email?: string | null
  serviceTypeId?: string | null
  universityId?: string | null
  facultyId?: string | null
  programId?: string | null
  leadSourceId?: string | null
  ownerId?: string
  status?: string
  boardOrder?: number
}

export class LeadService {
  private async getNextBoardOrder(workspaceId: string, status: string, db: DbClient = prisma) {
    const result = await db.lead.aggregate({
      where: {
        workspaceId,
        status,
        deletedAt: null,
      },
      _max: {
        boardOrder: true,
      },
    })

    return (result._max.boardOrder ?? -1) + 1
  }

  async findMany(filters: LeadFilters) {
    const { workspaceId, q, status, leadSourceId, ownerId, page = 1, limit = 50, cursor } = filters
    const statusFilterIds = getLeadStageFilterIds(status)
    
    const where: LeadWhereClause = {
      workspaceId,
      deletedAt: null,
      ...(statusFilterIds.length > 0
        ? {
            status: { in: statusFilterIds },
          }
        : {
            status: { notIn: [...HIDDEN_LEAD_STATUSES] },
          }),
      ...(leadSourceId && { leadSourceId }),
      ...(ownerId && { ownerId }),
      ...(q && {
        OR: [
          { title: { contains: q, mode: INSENSITIVE_MODE } },
          { name: { contains: q, mode: INSENSITIVE_MODE } },
          { email: { contains: q, mode: INSENSITIVE_MODE } },
          { phone: { contains: q, mode: INSENSITIVE_MODE } },
        ],
      }),
    }

    const take = limit + 1

    const [leads, total] = await Promise.all([
      prisma.lead.findMany({
        where,
        include: {
          owner: { select: { id: true, name: true, email: true } },
          leadSource: { select: { id: true, name: true, slug: true } },
          serviceType: { select: { id: true, key: true, name: true } },
          university: { select: { id: true, name: true } },
          faculty: { select: { id: true, name: true } },
          program: { select: { id: true, name: true, degree: true } },
        },
        orderBy: [{ boardOrder: "asc" }, { createdAt: "desc" }, { id: "desc" }],
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : { skip: (page - 1) * limit }),
        take,
      }),
      prisma.lead.count({ where }),
    ])

    const hasMore = leads.length > limit
    const resultLeads = hasMore ? leads.slice(0, limit) : leads
    const nextCursor = hasMore && resultLeads.length > 0 ? resultLeads[resultLeads.length - 1].id : null

    return {
      data: resultLeads.map((lead: (typeof resultLeads)[number]) => mapLeadStatus(lead)),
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
    const lead = await prisma.lead.findFirst({
      where: { id, workspaceId, deletedAt: null },
      include: {
        owner: { select: { id: true, name: true, email: true } },
        leadSource: { select: { id: true, name: true, slug: true } },
        serviceType: { select: { id: true, key: true, name: true } },
        university: { select: { id: true, name: true } },
        faculty: { select: { id: true, name: true } },
        program: { select: { id: true, name: true, degree: true } },
        contact: {
          select: {
            identities: {
              select: {
                provider: true,
                username: true,
                externalId: true,
              },
            },
          },
        },
      },
    })

    return lead ? mapLeadStatus(lead) : null
  }

  async create(input: LeadCreateInput, db: DbClient = prisma, options?: { skipLogging?: boolean }) {
    const { workspaceId, ...data } = input
    const normalizedStatus = normalizeLeadStageId(data.status)
    const targetStatus = normalizedStatus || "NEW"
    const boardOrder =
      typeof data.boardOrder === "number" && Number.isInteger(data.boardOrder) && data.boardOrder >= 0
        ? data.boardOrder
        : await this.getNextBoardOrder(workspaceId, targetStatus, db)

    const lead = await db.lead.create({
      data: {
        ...data,
        workspaceId,
        status: targetStatus,
        boardOrder,
      },
      include: {
        owner: { select: { id: true, name: true, email: true } },
        leadSource: { select: { id: true, name: true, slug: true } },
        serviceType: { select: { id: true, key: true, name: true } },
        university: { select: { id: true, name: true } },
        faculty: { select: { id: true, name: true } },
        program: { select: { id: true, name: true, degree: true } },
      },
    })

    if (!options?.skipLogging) {
      logger.info({
        type: "business_event",
        event: "lead_created",
        leadId: lead.id,
        workspaceId,
      })
    }

    return mapLeadStatus(lead)
  }

  async update(id: string, workspaceId: string, input: LeadUpdateInput) {
    const normalizedStatus = input.status !== undefined
      ? normalizeLeadStageId(input.status) ?? input.status
      : undefined
    const existingLead = await prisma.lead.findFirst({
      where: { id, workspaceId, deletedAt: null },
      select: { status: true },
    })

    if (!existingLead) {
      throw new Error("Lead not found")
    }

    const data: LeadUpdateMutationData = {
      ...input,
      status: normalizedStatus,
    }

    if (normalizedStatus && normalizedStatus !== existingLead.status && input.boardOrder === undefined) {
      data.boardOrder = await this.getNextBoardOrder(workspaceId, normalizedStatus)
    }

    const lead = await prisma.lead.update({
      where: { id, workspaceId },
      data,
      include: {
        owner: { select: { id: true, name: true, email: true } },
        leadSource: { select: { id: true, name: true, slug: true } },
        serviceType: { select: { id: true, key: true, name: true } },
        university: { select: { id: true, name: true } },
        faculty: { select: { id: true, name: true } },
        program: { select: { id: true, name: true, degree: true } },
        contact: {
          select: {
            identities: {
              select: {
                provider: true,
                username: true,
                externalId: true,
              },
            },
          },
        },
      },
    })

    logger.info({
      type: "business_event",
      event: "lead_updated",
      leadId: id,
      workspaceId,
    })

    return mapLeadStatus(lead)
  }

  async delete(id: string, workspaceId: string) {
    await prisma.lead.update({
      where: { id, workspaceId },
      data: { deletedAt: new Date() },
    })

    logger.info({
      type: "business_event",
      event: "lead_deleted",
      leadId: id,
      workspaceId,
    })
  }

  async updateStatus(id: string, workspaceId: string, status: string) {
    const normalizedStatus = normalizeLeadStageId(status) ?? status
    const nextBoardOrder = await this.getNextBoardOrder(workspaceId, normalizedStatus)
    const lead = await prisma.lead.update({
      where: { id, workspaceId },
      data: { status: normalizedStatus, boardOrder: nextBoardOrder },
    })

    logger.info({
      type: "business_event",
      event: "lead_status_changed",
      leadId: id,
      workspaceId,
      status: normalizedStatus,
    })

    return mapLeadStatus(lead)
  }

  /**
   * Get kanban board data with leads grouped by status
   * Includes overdue task count for each lead
   */
  async getKanbanData(workspaceId: string, ownerId?: string) {
    const leadStages = await listLeadStages(workspaceId)
    const leads = await prisma.lead.findMany({
      where: {
        workspaceId,
        deletedAt: null,
        status: { notIn: [...HIDDEN_LEAD_STATUSES] },
        ...(ownerId ? { ownerId } : {}),
      },
      include: {
        owner: true,
        leadSource: true,
        contact: true,
        serviceType: { select: { id: true, key: true, name: true } },
        university: { select: { id: true, name: true } },
        faculty: { select: { id: true, name: true } },
        program: { select: { id: true, name: true, degree: true } },
        tasks: {
          where: { isDone: false, dueAt: { lt: new Date() }, deletedAt: null },
          select: { id: true }
        }
      },
      orderBy: [{ boardOrder: "asc" }, { createdAt: "desc" }],
    })

    const mappedLeads = leads.map((lead: (typeof leads)[number]) => ({
      ...mapLeadStatus(lead),
      overdueTaskCount: lead.tasks.length,
    }))

    return {
      statuses: leadStages.map((stage: (typeof leadStages)[number]) => ({
        id: stage.id,
        name: stage.name,
        color: stage.color,
        isCustom: stage.isCustom,
      })),
      leads: mappedLeads,
    }
  }

  /**
   * Get kanban board data (legacy method)
   */
  async getKanbanBoard(workspaceId: string, ownerId?: string) {
    const leads = await prisma.lead.findMany({
      where: {
        workspaceId,
        deletedAt: null,
        status: { notIn: [...HIDDEN_LEAD_STATUSES] },
        ...(ownerId ? { ownerId } : {}),
      },
      include: {
        owner: { select: { id: true, name: true, avatarUrl: true } },
        leadSource: { select: { id: true, name: true } },
      },
      orderBy: [{ boardOrder: "asc" }, { createdAt: "desc" }],
    })

    const normalizedLeads = leads.map((lead: (typeof leads)[number]) => mapLeadStatus(lead))
    const statuses = LEAD_STATUSES.map((stage) => stage.id)
    const board = statuses.map((status) => ({
      status,
      leads: normalizedLeads.filter((lead: (typeof normalizedLeads)[number]) => lead.status === status),
    }))

    return board
  }
}

export const leadService = new LeadService()
