import { type Prisma } from "@prisma/client"
import { prisma } from "../db"
import { logger } from "../logger"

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

export interface LeadCreateInput {
  workspaceId: string
  title?: string | null
  name?: string | null
  phone?: string | null
  email?: string | null
  leadSourceId?: string
  ownerId: string
  status?: string
}

export interface LeadUpdateInput {
  title?: string | null
  name?: string | null
  phone?: string | null
  email?: string | null
  leadSourceId?: string | null
  ownerId?: string
  status?: string
}

export class LeadService {
  async findMany(filters: LeadFilters) {
    const { workspaceId, q, status, leadSourceId, ownerId, page = 1, limit = 50, cursor } = filters
    
    const where: Prisma.LeadWhereInput = {
      workspaceId,
      deletedAt: null,
      ...(status && { status }),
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
      data: resultLeads,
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
    return prisma.lead.findFirst({
      where: { id, workspaceId, deletedAt: null },
      include: {
        owner: { select: { id: true, name: true, email: true } },
        leadSource: { select: { id: true, name: true, slug: true } },
      },
    })
  }

  async create(input: LeadCreateInput) {
    const { workspaceId, ...data } = input

    const lead = await prisma.lead.create({
      data: {
        ...data,
        workspaceId,
        status: data.status || "NEW",
      },
      include: {
        owner: { select: { id: true, name: true, email: true } },
        leadSource: { select: { id: true, name: true, slug: true } },
      },
    })

    logger.info({
      type: "business_event",
      event: "lead_created",
      leadId: lead.id,
      workspaceId,
    })

    return lead
  }

  async update(id: string, workspaceId: string, input: LeadUpdateInput) {
    const lead = await prisma.lead.update({
      where: { id, workspaceId },
      data: input,
      include: {
        owner: { select: { id: true, name: true, email: true } },
        leadSource: { select: { id: true, name: true, slug: true } },
      },
    })

    logger.info({
      type: "business_event",
      event: "lead_updated",
      leadId: id,
      workspaceId,
    })

    return lead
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
    const lead = await prisma.lead.update({
      where: { id, workspaceId },
      data: { status },
    })

    logger.info({
      type: "business_event",
      event: "lead_status_changed",
      leadId: id,
      workspaceId,
      status,
    })

    return lead
  }

  async getKanbanBoard(workspaceId: string) {
    const leads = await prisma.lead.findMany({
      where: { workspaceId, deletedAt: null },
      include: {
        owner: { select: { id: true, name: true, avatarUrl: true } },
        leadSource: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
    })

    const statuses = ["NEW", "CONTACTED", "QUALIFIED", "UNQUALIFIED", "CONVERTED"]
    const board = statuses.map(status => ({
      status,
      leads: leads.filter(l => l.status === status),
    }))

    return board
  }
}

export const leadService = new LeadService()
