/**
 * Lead Service
 *
 * Bu service barcha lead operatsiyalarini o'z ichiga oladi:
 * - Lead CRUD operations
 * - Kanban board data
 * - Status management
 */

import { logger } from "../logger"
import { bumpDashboardCacheVersion } from "../cache"
import { findLeadColumnId, mapLegacyLeadStatusesToColumns } from "../lead-columns"
import { listLeadStages, normalizeLeadStageId, type LeadStageItem } from "../lead-stages"
import type { TransactionClient } from "../db/transaction-client"
import { BOARD_TOP_ORDER } from "./deal/deal.enums"
import * as repository from "./lead.repository"

/** Lead status definitions for kanban board */
export const LEAD_STATUSES = [
  { id: "NEW", name: "Yangi lid", color: "#3b82f6" },
  { id: "CONTACTED", name: "Aloqa qilindi", color: "#f59e0b" },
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

const KANBAN_DEFAULT_LIMIT = 50
const KANBAN_MAX_LIMIT = 100

function clampKanbanLimit(limit: number | undefined): number {
  if (typeof limit !== "number" || !Number.isFinite(limit) || limit <= 0) return KANBAN_DEFAULT_LIMIT
  return Math.min(Math.trunc(limit), KANBAN_MAX_LIMIT)
}

function isConvertedStageId(stageId: string): boolean {
  return normalizeLeadStageId(stageId) === "CONVERTED"
}

function isUnassignedStageId(stageId: string): boolean {
  return normalizeLeadStageId(stageId) === "UNASSIGNED"
}

/** Ustun → unga tushadigan status kalitlari (stage id + shu ustunda ko'rinadigan eski statuslar) */
function mapColumnStatusKeys(leadStages: readonly LeadStageItem[]): Map<string, string[]> {
  const statusKeysByColumn = new Map(leadStages.map((stage) => [stage.id, [stage.id]]))
  for (const [legacyStatus, stageId] of mapLegacyLeadStatusesToColumns(leadStages)) {
    statusKeysByColumn.get(stageId)?.push(legacyStatus)
  }
  return statusKeysByColumn
}

type KanbanLeadRow = Awaited<ReturnType<typeof repository.findKanbanColumnLeads>>[number]

export interface LeadKanbanStatusDto {
  id: string
  name: string
  color: string
  isCustom: boolean
  order: number
  total: number
  hasMore: boolean
  nextCursor: string | null
  isConversion: boolean
}

export interface LeadKanbanOptions {
  /** Har bir ustun uchun kartalar soni (default 50, max 100) */
  limit?: number
  /** Faqat shu ustun (keyingi sahifa uchun) */
  status?: string
  cursor?: string | null
  /** Bitta kartani qaytarish (realtime) */
  leadId?: string
  /** Qidiruv: lid va unga bog'langan mijozning ismi, telefoni, emaili */
  q?: string
  leadSourceId?: string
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

/** Karta doskada qayerga qo'yilgani: ustundagi yuqori qo'shnisi (null — ustun boshi) */
export interface LeadBoardPosition {
  afterLeadId: string | null
  pipelineId?: string | null
}

type LeadDbClient = TransactionClient

export class LeadService {
  private async openBoardSlot(workspaceId: string, status: string, position: LeadBoardPosition) {
    const leadStages = await listLeadStages(workspaceId, position.pipelineId)
    const columnId = findLeadColumnId(leadStages, status) ?? status
    return repository.openLeadBoardSlotAfter({
      workspaceId,
      statusKeys: mapColumnStatusKeys(leadStages).get(columnId) ?? [status],
      afterLeadId: position.afterLeadId,
    })
  }

  /** Lidni o'z ustuni ichida ko'chiradi (egasi, orgUnit va status o'zgarmaydi) */
  async moveWithinColumn(id: string, workspaceId: string, status: string, position: LeadBoardPosition) {
    const boardOrder = await this.openBoardSlot(workspaceId, status, position)
    await repository.setLeadBoardOrder(id, workspaceId, boardOrder)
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
        : BOARD_TOP_ORDER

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

  async update(id: string, workspaceId: string, input: LeadUpdateInput, position?: LeadBoardPosition) {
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
      data.boardOrder = position?.afterLeadId
        ? await this.openBoardSlot(workspaceId, normalizedStatus, position)
        : BOARD_TOP_ORDER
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
    await bumpDashboardCacheVersion(workspaceId).catch((error: unknown) => {
      logger.warn({ err: error, workspaceId }, "[leads] dashboard cache version bump failed")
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
    const lead = await repository.updateLeadRecord(id, workspaceId, {
      status: normalizedStatus,
      boardOrder: BOARD_TOP_ORDER,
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

  /**
   * Lid kanbani: har bir ustun (bosqich) alohida sahifalanadi (`limit` — ustun boshiga),
   * ustun sanog'i (`total`) server tomonida. Kartalar vazifa/xabar massivlarisiz — faqat sanoqlar.
   *  - `options.status` + `options.cursor` — faqat shu ustunning keyingi sahifasi;
   *  - `options.leadId` — bitta karta (realtime yangilash), `statuses: []`.
   */
  async getKanbanData(
    workspaceId: string,
    ownerId?: string,
    pipelineId?: string | null,
    options: LeadKanbanOptions = {}
  ) {
    const limit = clampKanbanLimit(options.limit)
    const [leadStages, useDealMapping] = await Promise.all([
      listLeadStages(workspaceId, pipelineId),
      pipelineId ? repository.pipelineHasActiveDeals(workspaceId, pipelineId) : Promise.resolve(false),
    ])

    // Ikki tomonlama map: normalized lead status → stage id
    const stageIdByNormalized = new Map<string, string>()
    for (const stage of leadStages) {
      const normalized = normalizeLeadStageId(stage.id) ?? stage.id
      stageIdByNormalized.set(normalized, stage.id)
      stageIdByNormalized.set(stage.id, stage.id)
    }
    const legacyFallbackStageIds = mapLegacyLeadStatusesToColumns(leadStages)

    const resolveColumnId = (lead: { status: string; deals?: Array<{ stageId: string }> }) => {
      const normalizedStatus = normalizeLeadStageId(lead.status) ?? lead.status
      const selectedPipelineDealStageId = useDealMapping ? lead.deals?.[0]?.stageId ?? null : null
      const selectedPipelineDealStageKey =
        normalizeLeadStageId(selectedPipelineDealStageId) ?? selectedPipelineDealStageId
      const selectedPipelineMappedStatus = selectedPipelineDealStageKey
        ? stageIdByNormalized.get(selectedPipelineDealStageKey)
          ?? (selectedPipelineDealStageId ? stageIdByNormalized.get(selectedPipelineDealStageId) : undefined)
        : undefined
      return selectedPipelineMappedStatus
        ?? stageIdByNormalized.get(normalizedStatus)
        ?? stageIdByNormalized.get(lead.status)
        ?? legacyFallbackStageIds.get(normalizedStatus)
        ?? lead.status
    }

    const statusKeysByColumn = mapColumnStatusKeys(leadStages)

    const scope = {
      workspaceId,
      ownerId,
      pipelineId,
      useDealMapping,
      q: options.q,
      leadSourceId: options.leadSourceId,
    }
    const now = new Date()

    const toCards = async (leads: KanbanLeadRow[]) => {
      const taskStats = await repository.findLeadTaskStats(
        workspaceId,
        leads.map((lead) => lead.id),
        now
      )
      return leads.map((lead) => {
        const stats = taskStats.get(lead.id) ?? { total: 0, completed: 0, overdue: 0 }
        const ownerMembership = lead.owner?.memberships[0] ?? null
        const normalizedLead = mapLeadStatus(lead)
        const {
          _count: counts,
          owner: _owner,
          deals: _deals,
          ...leadPayload
        } = normalizedLead

        return {
          ...leadPayload,
          status: resolveColumnId(lead),
          completedTaskCount: stats.completed,
          totalTaskCount: stats.total,
          overdueTaskCount: stats.overdue,
          crmDocumentsCount: counts.crmDocuments,
          mentionCount: counts.internalMessages,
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
    }

    type KanbanLeadCard = Awaited<ReturnType<typeof toCards>>[number]

    if (options.leadId) {
      const lead = await repository.findKanbanLeadCard(scope, options.leadId)
      if (!lead) {
        return { statuses: [] as LeadKanbanStatusDto[], leads: [] as KanbanLeadCard[] }
      }
      const columnId = resolveColumnId(lead)
      const isVisibleColumn = leadStages.some((stage) => stage.id === columnId)
      if (!isVisibleColumn || isConvertedStageId(columnId) || (Boolean(ownerId) && isUnassignedStageId(columnId))) {
        return { statuses: [] as LeadKanbanStatusDto[], leads: [] as KanbanLeadCard[] }
      }
      return { statuses: [] as LeadKanbanStatusDto[], leads: await toCards([lead]) }
    }

    const targetStages = options.status
      ? leadStages.filter((stage) => stage.id === options.status)
      : leadStages

    const columns = await Promise.all(
      targetStages.map(async (stage) => {
        const statusKeys = statusKeysByColumn.get(stage.id) ?? [stage.id]
        if (Boolean(ownerId) && isUnassignedStageId(stage.id)) {
          return { stage, rows: [] as KanbanLeadRow[], total: 0, hasMore: false, nextCursor: null as string | null }
        }

        const query = {
          ...scope,
          columnId: stage.id,
          statusKeys,
          limit,
          cursor: options.status ? options.cursor ?? null : null,
        }
        // Bitimga o'tgan lidlar kartasi doskada chiqmaydi (ular Bitimlarda), lekin soni haqiqiy bo'lishi kerak
        const isConverted = isConvertedStageId(stage.id)
        const [fetched, total] = await Promise.all([
          isConverted ? ([] as KanbanLeadRow[]) : repository.findKanbanColumnLeads(query),
          repository.countKanbanColumnLeads({ ...query, includeConverted: isConverted || stage.isConversion }),
        ])
        const hasMore = fetched.length > limit
        const page = hasMore ? fetched.slice(0, limit) : fetched
        return {
          stage,
          // DB filtri taxminiy (legacy/bitim mapping) — yakuniy ustun mapping bilan tekshiriladi
          rows: page.filter((lead) => resolveColumnId(lead) === stage.id),
          total,
          hasMore,
          nextCursor: hasMore ? page[page.length - 1]?.id ?? null : null,
        }
      })
    )

    const seen = new Set<string>()
    const uniqueRows: KanbanLeadRow[] = []
    for (const column of columns) {
      for (const lead of column.rows) {
        if (seen.has(lead.id)) continue
        seen.add(lead.id)
        uniqueRows.push(lead)
      }
    }

    return {
      statuses: columns.map(({ stage, total, hasMore, nextCursor }): LeadKanbanStatusDto => ({
        id: stage.id,
        name: stage.name,
        color: stage.color,
        isCustom: stage.isCustom,
        order: stage.order,
        total,
        hasMore,
        nextCursor,
        isConversion: isConvertedStageId(stage.id) || stage.isConversion,
      })),
      leads: await toCards(uniqueRows),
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
