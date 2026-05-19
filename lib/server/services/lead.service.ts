/**
 * Lead Service
 *
 * Bu service barcha lead operatsiyalarini o'z ichiga oladi:
 * - Lead CRUD operations
 * - Kanban board data
 * - Status management
 */

import { logger } from "../logger"
import { listLeadStages, normalizeLeadStageId } from "../lead-stages"
import type { TransactionClient } from "../db/transaction-client"
import * as repository from "./lead.repository"

/** Lead status definitions for kanban board */
export const LEAD_STATUSES = [
  { id: "NEW", name: "Yangi lid", color: "#3b82f6" },
  { id: "CONTACTED", name: "Aloqa qilindi", color: "#f59e0b" },
  { id: "CONVERTED", name: "Bitimga o'tdi", color: "#8b5cf6" },
  { id: "JUNK", name: "Keraksiz", color: "#ef4444" },
] as const

const LEGACY_STAGE_FALLBACK_ORDER = ["NEW", "CONTACTED", "CONVERTED", "JUNK"] as const

const LEGACY_STAGE_NAME_KEYWORDS: Readonly<Record<(typeof LEGACY_STAGE_FALLBACK_ORDER)[number], readonly string[]>> = {
  NEW: ["yangi", "new"],
  CONTACTED: ["aloqa", "contact"],
  CONVERTED: ["bitim", "convert"],
  JUNK: ["keraksiz", "junk", "rad"],
}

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

function normalizeStageName(value: string): string {
  return value.trim().toLocaleLowerCase("uz-UZ")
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
  orgUnitId?: string | null
  status?: string
  statusChangedAt?: Date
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
  orgUnitId?: string | null
  status?: string
  statusChangedAt?: Date
  boardOrder?: number
}

type LeadDbClient = TransactionClient

export class LeadService {
  private async getNextBoardOrder(workspaceId: string, status: string, db?: LeadDbClient) {
    return repository.findNextLeadBoardOrder(workspaceId, status, db)
  }

  async findMany(filters: LeadFilters) {
    const { page = 1, limit = 50, cursor } = filters
    const { leads, total, nextCursor, hasMore } = await repository.findLeads(filters)

    return {
      data: leads.map((lead: (typeof leads)[number]) => mapLeadStatus(lead)),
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
    const lead = await repository.findLeadById(id, workspaceId)
    return lead ? mapLeadStatus(lead) : null
  }

  async create(input: LeadCreateInput, db?: LeadDbClient, options?: { skipLogging?: boolean }) {
    const { workspaceId, ...data } = input
    const normalizedStatus = normalizeLeadStageId(data.status)
    const targetStatus = normalizedStatus || "NEW"
    const boardOrder =
      typeof data.boardOrder === "number" && Number.isInteger(data.boardOrder) && data.boardOrder >= 0
        ? data.boardOrder
        : await this.getNextBoardOrder(workspaceId, targetStatus, db)

    const lead = await repository.createLeadRecord(
      {
        ...data,
        workspaceId,
        status: targetStatus,
        boardOrder,
      },
      db
    )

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
    const existingLead = await repository.findLeadStatusRecord(id, workspaceId)

    if (!existingLead) {
      throw new Error("Lead not found")
    }

    const data: LeadUpdateInput = {
      ...input,
      status: normalizedStatus,
    }

    if (normalizedStatus && normalizedStatus !== existingLead.status && input.boardOrder === undefined) {
      data.boardOrder = await this.getNextBoardOrder(workspaceId, normalizedStatus)
    }
    if (normalizedStatus && normalizedStatus !== existingLead.status) {
      data.statusChangedAt = new Date()
    }

    const lead = await repository.updateLeadRecord(id, workspaceId, data)

    logger.info({
      type: "business_event",
      event: "lead_updated",
      leadId: id,
      workspaceId,
    })

    return mapLeadStatus(lead)
  }

  async delete(id: string, workspaceId: string) {
    await repository.softDeleteLeadRecord(id, workspaceId)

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
    const lead = await repository.updateLeadRecord(id, workspaceId, {
      status: normalizedStatus,
      boardOrder: nextBoardOrder,
      statusChangedAt: new Date(),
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

  async getKanbanData(workspaceId: string, ownerId?: string, pipelineId?: string | null) {
    const [leadStages, leads] = await Promise.all([
      listLeadStages(workspaceId, pipelineId),
      repository.findKanbanLeads(workspaceId, ownerId, pipelineId),
    ])

    // Stage ID → normalized ID mapping (masalan "NEW" → "NEW", cuid → cuid)
    // Lead status "NEW" ni stage ID "NEW" bilan moslashtirish uchun
    // Shuningdek stage ID cuid bo'lsa, lead status ham cuid bo'lishi kerak
    // Ikki tomonlama map: normalized lead status → stage id
    const stageIdByNormalized = new Map<string, string>()
    for (const stage of leadStages) {
      const normalized = normalizeLeadStageId(stage.id) ?? stage.id
      stageIdByNormalized.set(normalized, stage.id)
      stageIdByNormalized.set(stage.id, stage.id)
    }
    const nonUnassignedStages = leadStages.filter((stage) => {
      const normalized = normalizeLeadStageId(stage.id) ?? stage.id
      return normalized !== "UNASSIGNED"
    })
    const legacyFallbackStageIds = new Map<string, string>()
    for (const [index, legacyStatus] of LEGACY_STAGE_FALLBACK_ORDER.entries()) {
      if (stageIdByNormalized.has(legacyStatus)) {
        continue
      }

      const keywords = LEGACY_STAGE_NAME_KEYWORDS[legacyStatus]
      const keywordMatch = nonUnassignedStages.find((stage) => {
        const stageName = normalizeStageName(stage.name)
        return keywords.some((keyword) => stageName.includes(keyword))
      })
      const positionalMatch = nonUnassignedStages[index] ?? null
      const fallbackStageId = keywordMatch?.id ?? positionalMatch?.id ?? null
      if (fallbackStageId) {
        legacyFallbackStageIds.set(legacyStatus, fallbackStageId)
      }
    }

    const now = Date.now()
    const mappedLeads = leads.map((lead: (typeof leads)[number]) => {
      const completedTaskCount = lead.tasks.filter((task) => task.isDone).length
      const overdueTaskCount = lead.tasks.filter(
        (task) => !task.isDone && task.dueAt.getTime() < now
      ).length
      const mentionCount = lead.internalMessages.reduce(
        (sum, message) => sum + message.mentions.length,
        0
      )
      const ownerMembership = lead.owner?.memberships[0] ?? null
      const normalizedLead = mapLeadStatus(lead)

      // Lead status ni board stage ID'siga moslashtir
      const normalizedStatus = normalizeLeadStageId(normalizedLead.status) ?? normalizedLead.status
      const selectedPipelineDealStageId = pipelineId ? lead.deals[0]?.stageId ?? null : null
      const selectedPipelineDealStageKey =
        normalizeLeadStageId(selectedPipelineDealStageId) ?? selectedPipelineDealStageId
      const selectedPipelineMappedStatus = selectedPipelineDealStageKey
        ? stageIdByNormalized.get(selectedPipelineDealStageKey)
          ?? (selectedPipelineDealStageId ? stageIdByNormalized.get(selectedPipelineDealStageId) : undefined)
        : undefined
      const mappedStatus = selectedPipelineMappedStatus
        ?? stageIdByNormalized.get(normalizedStatus)
        ?? stageIdByNormalized.get(normalizedLead.status)
        ?? legacyFallbackStageIds.get(normalizedStatus)
        ?? normalizedLead.status

      const {
        tasks: _tasks,
        internalMessages: _internalMessages,
        _count: _counts,
        owner: _owner,
        deals: _deals,
        ...leadPayload
      } = normalizedLead

      return {
        ...leadPayload,
        status: mappedStatus,
        completedTaskCount,
        totalTaskCount: lead.tasks.length,
        overdueTaskCount,
        crmDocumentsCount: lead._count.crmDocuments,
        mentionCount,
        owner: lead.owner
          ? {
              id: lead.owner.id,
              name: lead.owner.name,
              email: lead.owner.email,
              avatarUrl: lead.owner.avatarUrl,
              roleLabel: ownerMembership?.customRole?.name || (ownerMembership?.role === "admin" ? "Admin" : "Xodim"),
            }
          : null,
      }
    })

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

  async getKanbanBoard(workspaceId: string, ownerId?: string) {
    const leads = await repository.findLegacyKanbanLeads(workspaceId, ownerId)
    const normalizedLeads = leads.map((lead: (typeof leads)[number]) => mapLeadStatus(lead))
    const statuses = LEAD_STATUSES.map((stage) => stage.id)

    return statuses.map((status) => ({
      status,
      leads: normalizedLeads.filter((lead: (typeof normalizedLeads)[number]) => lead.status === status),
    }))
  }
}

export const leadService = new LeadService()
