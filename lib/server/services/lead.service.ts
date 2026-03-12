/**
 * Lead Service
 * 
 * Bu service barcha lead operatsiyalarini o'z ichiga oladi:
 * - Lead CRUD operations
 * - Kanban board data
 * - Status management
 */

import { type Prisma } from "@prisma/client"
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
}

type DbClient = Prisma.TransactionClient | typeof prisma

export class LeadService {
  async findMany(filters: LeadFilters) {
    const { workspaceId, q, status, leadSourceId, ownerId, page = 1, limit = 50, cursor } = filters
    const statusFilterIds = getLeadStageFilterIds(status)
    
    const where: Prisma.LeadWhereInput = {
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
          { title: { contains: q, mode: "insensitive" } },
          { name: { contains: q, mode: "insensitive" } },
          { email: { contains: q, mode: "insensitive" } },
          { phone: { contains: q, mode: "insensitive" } },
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
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : { skip: (page - 1) * limit }),
        take,
      }),
      prisma.lead.count({ where }),
    ])

    const hasMore = leads.length > limit
    const resultLeads = hasMore ? leads.slice(0, limit) : leads
    const nextCursor = hasMore && resultLeads.length > 0 ? resultLeads[resultLeads.length - 1].id : null

    return {
      data: resultLeads.map((lead) => mapLeadStatus(lead)),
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

    const lead = await db.lead.create({
      data: {
        ...data,
        workspaceId,
        status: normalizedStatus || "NEW",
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

    const lead = await prisma.lead.update({
      where: { id, workspaceId },
      data: {
        ...input,
        status: normalizedStatus,
      },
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
    const lead = await prisma.lead.update({
      where: { id, workspaceId },
      data: { status: normalizedStatus },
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
      orderBy: { createdAt: "desc" },
    })

    const mappedLeads = leads.map(l => ({
      ...mapLeadStatus(l),
      overdueTaskCount: l.tasks.length
    }))

    return {
      statuses: leadStages.map((stage) => ({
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
      orderBy: { createdAt: "desc" },
    })

    const normalizedLeads = leads.map((lead) => mapLeadStatus(lead))
    const statuses = LEAD_STATUSES.map((stage) => stage.id)
    const board = statuses.map(status => ({
      status,
      leads: normalizedLeads.filter((lead) => lead.status === status),
    }))

    return board
  }
}

export const leadService = new LeadService()
