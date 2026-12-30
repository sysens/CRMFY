import { Prisma } from "@prisma/client"
import { CustomFieldEntityType, TimelineEntityType } from "@/lib/shared/prisma-enums"

import type { AuthenticatedContext } from "@/lib/server/api-handler"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import {
  assertRequiredCustomFields,
  type CustomFieldValueInput,
  upsertCustomFieldValues,
} from "@/lib/server/custom-fields"
import { invalidateEntityCache } from "@/lib/server/db/cache"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import {
  resolveEducationPreference,
  resolveServiceTypeContext,
} from "@/lib/server/entity-preferences"
import { emitEvent, recordTimelineEvent } from "@/lib/server/events"
import { ensureLeadSource, getLeadSourceByIdOrSlug, slugifyLeadSource } from "@/lib/server/lead-sources"
import { logger } from "@/lib/server/logger"
import { createNotifications } from "@/lib/server/notifications"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import * as repository from "@/lib/server/services/deal/deal.repository"
import { ensureStageScope } from "@/lib/server/pipeline-scope"
import { sanitizePlainText } from "@/lib/server/sanitize"
import { BOARD_TOP_ORDER, DealStatus, isClosingStatus } from "@/lib/server/services/deal/deal.enums"
import { getEffectiveDealStatus } from "@/lib/server/services/deal/stage-status"
import { serializeDeal } from "@/lib/server/services/deal/deal.serializer"
import { invalidateDealCaches } from "@/lib/server/services/deal/deal.service"
import { resolveClosedAtTransition } from "@/lib/server/services/deal/deal-transition"
import type { DealKanbanFilters } from "@/lib/server/services/deal/deal.types"
import { assertMemberCanOwnEntity } from "@/lib/server/services/deal/owner-eligibility"
import { isSupportedCurrencyInput, normalizeCurrencyForStorage } from "@/lib/currency"
import { orgStructureService } from "@/lib/server/services/org-structure"

export const DEAL_VERSION_CONFLICT_ERROR = "Conflict: Deal was modified by another user"

export interface ManualDealCreateInput {
  title: string
  pipelineId: string
  stageId: string
  contactId?: string
  contactName?: string
  ownerId?: string
  serviceTypeId?: string | null
  universityId?: string | null
  facultyId?: string | null
  programId?: string | null
  valueCents?: number
  currency?: string
  leadSource?: string
  leadSourceId?: string
  utmSource?: string | null
  utmMedium?: string | null
  utmCampaign?: string | null
  utmTerm?: string | null
  utmContent?: string | null
  customFields?: CustomFieldValueInput[]
}

export interface ManualDealUpdateInput {
  title?: string
  pipelineId?: string
  stageId?: string
  contactId?: string | null
  ownerId?: string | null
  serviceTypeId?: string | null
  universityId?: string | null
  facultyId?: string | null
  programId?: string | null
  valueCents?: number
  boardOrder?: number
  currency?: string
  status?: DealStatus | "open" | "won" | "lost"
  leadSource?: string | null
  leadSourceId?: string | null
  customFields?: CustomFieldValueInput[]
}

type BulkDealRow = {
  id: string
  ownerId: string | null
}

/** Kanban bilan bir xil filtrlar (workspaceId'siz) */
export type DealExportFilterInput = Omit<DealKanbanFilters, "workspaceId" | "cursor" | "limit">

function ensureSupportedCurrency(currency: string | undefined): void {
  if (currency && !isSupportedCurrencyInput(currency)) {
    throw new Error("Unsupported currency. Allowed: USD, UZS, RUB, EUR, TR")
  }
}

async function ensureWorkspaceMemberExists(workspaceId: string, userId: string): Promise<void> {
  const member = await repository.findWorkspaceMember(workspaceId, userId)

  if (!member) {
    throw new Error("Owner not in workspace")
  }
}

async function resolveWorkspaceMemberOrgUnitId(workspaceId: string, userId: string): Promise<string | null> {
  const member = await repository.findWorkspaceMember(workspaceId, userId)
  if (member?.orgUnitId) {
    return member.orgUnitId
  }

  return orgStructureService.getWorkspaceRootOrgUnitId(workspaceId)
}

function capitalizeTitle(raw: string): string {
  const title = sanitizePlainText(raw, 255)
  return title.charAt(0).toUpperCase() + title.slice(1)
}

async function emitTimelineRealtime(workspaceId: string, dealId: string, timelineEventId: string, type: string) {
  await emitEvent({
    name: "timeline_event",
    workspaceId,
    entityType: TimelineEntityType.deal,
    entityId: dealId,
    payload: { timelineEventId, type },
  })
}

export class DealManagementService {
  async createDeal(auth: AuthenticatedContext, input: ManualDealCreateInput) {
    ensureSupportedCurrency(input.currency)

    const workspaceId = auth.workspace.id
    const serviceType = await resolveServiceTypeContext({
      workspaceId,
      serviceTypeId: input.serviceTypeId,
    })
    const educationPreference = await resolveEducationPreference({
      workspaceId,
      universityId: input.universityId,
      facultyId: input.facultyId,
      programId: input.programId,
    })

    const scopedStage = await ensureStageScope(auth, workspaceId, input.stageId, "deals")
    if (scopedStage.failure) {
      throw new Error(scopedStage.failure.error)
    }
    if (scopedStage.value.pipelineId !== input.pipelineId) {
      throw new Error("Stage does not belong to pipeline")
    }

    const stage = await repository.findStageByWorkspace(scopedStage.value.id, workspaceId)
    if (!stage) {
      throw new Error("Stage not found")
    }

    if (input.contactId) {
      const contact = await repository.findContact(workspaceId, input.contactId)
      if (!contact) {
        throw new Error("Contact not found")
      }
    }

    let ownerId = input.ownerId
    const canEditAllDeals = await hasPermissionForAuth(auth, "deals:edit_all")
    if (!canEditAllDeals) {
      if (ownerId && ownerId !== auth.user.id) {
        throw new Error("Siz faqat o'zingizga biriktiriladigan bitim yarata olasiz")
      }
      ownerId = auth.user.id
    }
    if (ownerId == null) {
      ownerId = auth.user.id
    }
    if (ownerId !== auth.user.id) {
      // Rol NOMI emas, ruxsatlar (deals:edit/view) bo'yicha tekshiriladi
      await assertMemberCanOwnEntity(workspaceId, ownerId, "deals")
    } else {
      await ensureWorkspaceMemberExists(workspaceId, ownerId)
    }
    const finalOwnerId = ownerId
    const orgUnitId = scopedStage.value.pipeline.orgUnitId ?? await resolveWorkspaceMemberOrgUnitId(workspaceId, finalOwnerId)

    let leadSourceIdValue = input.leadSourceId
    let leadSourceSlug = input.leadSource ? slugifyLeadSource(input.leadSource) : undefined
    if (leadSourceIdValue) {
      const source = await getLeadSourceByIdOrSlug(workspaceId, leadSourceIdValue)
      if (!source) {
        throw new Error("Lead source not found")
      }
      leadSourceIdValue = source.id
      leadSourceSlug = source.slug
    } else if (leadSourceSlug) {
      const source = await ensureLeadSource(workspaceId, leadSourceSlug, input.leadSource)
      leadSourceIdValue = source.id
      leadSourceSlug = source.slug
    }

    await assertRequiredCustomFields({
      workspaceId,
      entityType: CustomFieldEntityType.deal,
      values: input.customFields ?? [],
      serviceTypeKey: serviceType.key,
    })

    const initialStatus = getEffectiveDealStatus(stage.stageType, stage.name)
    const contactName = input.contactName ? sanitizePlainText(input.contactName, 255) : ""

    // Kontakt + bitim + custom field'lar — bitta tranzaksiyada (yarim yaratilgan holat qolmasin)
    const deal = await repository.runDealTransaction(async (tx: TransactionClient) => {
      let contactId = input.contactId
      if (!contactId && contactName) {
        const contact = await repository.createContact(
          {
            workspaceId,
            name: contactName,
            // Egasiz kontakt yaratmaymiz — bitim egasiga biriktiriladi
            ownerId: finalOwnerId,
            serviceTypeId: serviceType.id,
            universityId: educationPreference.universityId,
            facultyId: educationPreference.facultyId,
            programId: educationPreference.programId,
          },
          tx
        )
        contactId = contact.id
      }

      const created = await repository.createDealSummary(
        {
          workspaceId,
          pipelineId: input.pipelineId,
          stageId: stage.id,
          orgUnitId,
          contactId,
          ownerId: finalOwnerId,
          serviceTypeId: serviceType.id,
          universityId: educationPreference.universityId,
          facultyId: educationPreference.facultyId,
          programId: educationPreference.programId,
          title: capitalizeTitle(input.title),
          valueCents: input.valueCents ?? 0,
          currency: normalizeCurrencyForStorage(input.currency),
          leadSource: leadSourceSlug,
          leadSourceId: leadSourceIdValue,
          utmSource: input.utmSource,
          utmMedium: input.utmMedium,
          utmCampaign: input.utmCampaign,
          utmTerm: input.utmTerm,
          utmContent: input.utmContent,
          status: initialStatus,
          boardOrder: BOARD_TOP_ORDER,
          ...(isClosingStatus(initialStatus) ? { closedAt: new Date() } : {}),
        },
        tx
      )

      if ((input.customFields?.length ?? 0) > 0) {
        await upsertCustomFieldValues({
          workspaceId,
          entityType: CustomFieldEntityType.deal,
          entityId: created.id,
          values: input.customFields ?? [],
          serviceTypeKey: serviceType.key,
          db: tx,
        })
      }

      return created
    })

    await createAuditLog({
      action: AuditAction.CREATE,
      entityType: "deal",
      entityId: deal.id,
      payload: { title: input.title, pipelineId: deal.pipelineId, stageId: deal.stageId, ownerId: finalOwnerId },
      userId: auth.user.id,
      workspaceId,
    })

    await recordTimelineEvent({
      workspaceId,
      entityType: TimelineEntityType.deal,
      entityId: deal.id,
      type: "deal.created",
      payload: { pipelineId: deal.pipelineId, stageId: deal.stageId },
    })

    await emitEvent({
      name: "deal.created",
      workspaceId,
      entityType: TimelineEntityType.deal,
      entityId: deal.id,
      payload: {
        dealId: deal.id,
        pipelineId: deal.pipelineId,
        stageId: deal.stageId,
        leadSourceId: deal.leadSourceId,
        actorUserId: auth.user.id,
      },
    })

    await invalidateDealCaches(workspaceId, [deal.id], [deal.pipelineId])
    if (!input.contactId && contactName) await invalidateEntityCache("contacts", workspaceId)
    return serializeDeal(workspaceId, deal.id)
  }

  async updateDeal(auth: AuthenticatedContext, id: string, input: ManualDealUpdateInput, currentVersion: number) {
    ensureSupportedCurrency(input.currency)

    const workspaceId = auth.workspace.id
    const deal = await repository.findDealByIdForManagement(id, workspaceId)
    if (!deal) {
      throw new Error("Not found")
    }
    if (currentVersion !== 0 && currentVersion !== deal.version) {
      throw new Error(DEAL_VERSION_CONFLICT_ERROR)
    }

    const serviceType = await resolveServiceTypeContext({
      workspaceId,
      serviceTypeId: input.serviceTypeId,
      fallbackServiceTypeId: input.serviceTypeId === undefined ? deal.serviceTypeId : null,
    })
    const hasEducationInput =
      input.universityId !== undefined || input.facultyId !== undefined || input.programId !== undefined
    const educationPreference = hasEducationInput
      ? await resolveEducationPreference({
          workspaceId,
          universityId: input.universityId,
          facultyId: input.facultyId,
          programId: input.programId,
          current: deal,
        })
      : null

    await assertRequiredCustomFields({
      workspaceId,
      entityType: CustomFieldEntityType.deal,
      entityId: deal.id,
      values: input.customFields ?? [],
      serviceTypeKey: serviceType.key,
    })

    const now = new Date()
    const data: Prisma.DealUncheckedUpdateManyInput = {
      version: { increment: 1 },
    }

    let targetStageId = deal.stageId
    let targetPipelineId = deal.pipelineId
    let targetStageStatus: string | null = null
    let targetOrgUnitId = deal.orgUnitId ?? null

    if (input.stageId) {
      const scopedStage = await ensureStageScope(auth, workspaceId, input.stageId, "deals")
      if (scopedStage.failure) {
        throw new Error(scopedStage.failure.error)
      }
      const stage = await repository.findStageByWorkspace(scopedStage.value.id, workspaceId)
      if (!stage) {
        throw new Error("Stage not found")
      }
      if (input.pipelineId && input.pipelineId !== stage.pipelineId) {
        throw new Error("Stage does not belong to pipeline")
      }
      targetStageId = stage.id
      targetPipelineId = stage.pipelineId
      targetStageStatus = getEffectiveDealStatus(stage.stageType, stage.name)
      if (stage.id !== deal.stageId || stage.pipelineId !== deal.pipelineId) {
        targetOrgUnitId = scopedStage.value.pipeline.orgUnitId ?? targetOrgUnitId
      }
    } else if (input.pipelineId && input.pipelineId !== deal.pipelineId) {
      throw new Error("Provide a stage in the target pipeline")
    }

    const stageChanged = targetStageId !== deal.stageId || targetPipelineId !== deal.pipelineId

    if (input.contactId !== undefined) {
      if (input.contactId === null) {
        data.contactId = null
      } else {
        const contact = await repository.findContact(workspaceId, input.contactId)
        if (!contact) {
          throw new Error("Contact not found")
        }
        data.contactId = contact.id
      }
    }

    const isBoardOrderOnly =
      input.boardOrder !== undefined &&
      Object.entries(input).every(([key, value]) => key === "boardOrder" || value === undefined)

    let nextOwnerId: string | null = deal.ownerId ?? null
    if (input.ownerId !== undefined) {
      const canEditAllDeals = await hasPermissionForAuth(auth, "deals:edit_all")
      if (!canEditAllDeals && input.ownerId !== auth.user.id) {
        throw new Error("Siz faqat o'zingizga biriktirilgan bitimni tanlashingiz mumkin")
      }
      if (input.ownerId === null) {
        nextOwnerId = null
      } else if (input.ownerId !== deal.ownerId) {
        if (input.ownerId === auth.user.id) {
          await ensureWorkspaceMemberExists(workspaceId, input.ownerId)
        } else {
          await assertMemberCanOwnEntity(workspaceId, input.ownerId, "deals")
        }
        nextOwnerId = input.ownerId
      }
    } else if (deal.ownerId == null && !isBoardOrderOnly) {
      // Egasiz bitimni haqiqiy tahrir qilgan xodim o'ziga oladi (tartiblash bunga kirmaydi)
      nextOwnerId = auth.user.id
    }

    const ownerChanged = nextOwnerId !== (deal.ownerId ?? null)
    if (ownerChanged) {
      data.ownerId = nextOwnerId
      if (nextOwnerId) {
        targetOrgUnitId = await resolveWorkspaceMemberOrgUnitId(workspaceId, nextOwnerId)
      }
    }

    if (input.leadSourceId) {
      const source = await getLeadSourceByIdOrSlug(workspaceId, input.leadSourceId)
      if (!source) {
        throw new Error("Lead source not found")
      }
      data.leadSource = source.slug
      data.leadSourceId = source.id
    } else if (input.leadSource !== undefined) {
      data.leadSource = input.leadSource === null ? null : slugifyLeadSource(input.leadSource)
    }

    // Status bosqich turidan kelib chiqadi; bosqich o'zgarmagan bo'lsa — aniq status (open/won/lost) qabul qilinadi
    const nextStatus = stageChanged
      ? targetStageStatus ?? deal.status
      : input.status ?? deal.status
    if (nextStatus !== deal.status) {
      data.status = nextStatus
      Object.assign(data, resolveClosedAtTransition(deal.status, nextStatus, now))
    }

    if (stageChanged) {
      data.stageId = targetStageId
      data.pipelineId = targetPipelineId
      data.stageChangedAt = now
      data.boardOrder = input.boardOrder ?? BOARD_TOP_ORDER
    } else if (input.boardOrder !== undefined) {
      data.boardOrder = input.boardOrder
    }

    if (input.serviceTypeId !== undefined) {
      data.serviceTypeId = serviceType.id
    }
    if (educationPreference) {
      data.universityId = educationPreference.universityId
      data.facultyId = educationPreference.facultyId
      data.programId = educationPreference.programId
    }
    if (input.title) data.title = sanitizePlainText(input.title, 255) || deal.title
    if (input.valueCents !== undefined) data.valueCents = input.valueCents
    if (input.currency) data.currency = normalizeCurrencyForStorage(input.currency)
    // orgUnit faqat egasi yoki voronka o'zgarganda qayta hisoblanadi
    if ((ownerChanged || stageChanged) && targetOrgUnitId !== (deal.orgUnitId ?? null)) {
      data.orgUnitId = targetOrgUnitId
    }

    const expectedVersion = currentVersion !== 0 ? currentVersion : deal.version
    const stageTimelinePayload = {
      fromStageId: deal.stageId,
      toStageId: targetStageId,
      fromPipelineId: deal.pipelineId,
      toPipelineId: targetPipelineId,
    }

    // update + audit + custom fields + timeline — bitta tranzaksiyada, optimistic lock bilan
    const timelineEvent = await repository.runDealTransaction(async (tx: TransactionClient) => {
      const result = await tx.deal.updateMany({
        where: { id: deal.id, workspaceId, deletedAt: null, version: expectedVersion },
        data,
      })
      if (result.count !== 1) {
        throw new Error(DEAL_VERSION_CONFLICT_ERROR)
      }

      await createAuditLog(
        {
          action: AuditAction.UPDATE,
          entityType: "deal",
          entityId: deal.id,
          payload: data,
          userId: auth.user.id,
          workspaceId,
        },
        { db: tx, strict: true }
      )

      if ((input.customFields?.length ?? 0) > 0) {
        await upsertCustomFieldValues({
          workspaceId,
          entityType: CustomFieldEntityType.deal,
          entityId: deal.id,
          values: input.customFields ?? [],
          serviceTypeKey: serviceType.key,
          db: tx,
        })
      }

      if (!stageChanged) return null

      return tx.timelineEvent.create({
        data: {
          workspaceId,
          entityType: TimelineEntityType.deal,
          entityId: deal.id,
          type: "deal.stage_changed",
          payloadJson: stageTimelinePayload,
        },
        select: { id: true },
      })
    })

    await invalidateDealCaches(workspaceId, [deal.id], [deal.pipelineId, targetPipelineId])

    if (timelineEvent) {
      await emitTimelineRealtime(workspaceId, deal.id, timelineEvent.id, "deal.stage_changed")
    }

    if (stageChanged) {
      await emitEvent({
        name: "deal.stage_changed",
        workspaceId,
        entityType: TimelineEntityType.deal,
        entityId: deal.id,
        payload: { dealId: deal.id, ...stageTimelinePayload, actorUserId: auth.user.id },
      })
    }

    // "Maydon o'zgardi" robotlari uchun (automation engine bilan bir xil payload: field/from/to)
    const trackedFieldChanges: Array<{ field: string; from: string | number | null; to: string | number | null }> = []
    if (typeof data.valueCents === "number" && data.valueCents !== deal.valueCents) {
      trackedFieldChanges.push({ field: "valueCents", from: deal.valueCents, to: data.valueCents })
    }
    if (typeof data.currency === "string" && data.currency !== deal.currency) {
      trackedFieldChanges.push({ field: "currency", from: deal.currency, to: data.currency })
    }
    if (typeof data.title === "string" && data.title !== deal.title) {
      trackedFieldChanges.push({ field: "title", from: deal.title, to: data.title })
    }
    if (typeof data.status === "string" && data.status !== deal.status) {
      trackedFieldChanges.push({ field: "status", from: deal.status, to: data.status })
    }
    if (data.leadSourceId !== undefined && data.leadSourceId !== deal.leadSourceId) {
      trackedFieldChanges.push({
        field: "leadSourceId",
        from: deal.leadSourceId ?? null,
        to: typeof data.leadSourceId === "string" ? data.leadSourceId : null,
      })
    }
    for (const change of trackedFieldChanges) {
      await emitEvent({
        name: "deal.field_changed",
        workspaceId,
        entityType: TimelineEntityType.deal,
        entityId: deal.id,
        payload: { dealId: deal.id, ...change, actorUserId: auth.user.id, via: "manual" },
      })
    }

    if (ownerChanged) {
      await emitEvent({
        name: "deal.owner_changed",
        workspaceId,
        entityType: TimelineEntityType.deal,
        entityId: deal.id,
        payload: {
          dealId: deal.id,
          fromUserId: deal.ownerId ?? null,
          toUserId: nextOwnerId,
          actorUserId: auth.user.id,
          via: "manual",
        },
      })
    }

    return serializeDeal(workspaceId, deal.id)
  }

  async deleteDeal(workspaceId: string, id: string, userId: string) {
    const deal = await repository.findDealByIdForManagement(id, workspaceId)
    if (!deal) {
      throw new Error("Not found")
    }

    const now = new Date()
    await repository.softDeleteDealCascade(workspaceId, id, now)

    await createAuditLog({
      action: AuditAction.DELETE,
      entityType: "deal",
      entityId: id,
      userId,
      workspaceId,
      payload: { title: deal.title },
    })

    await repository.createDealTimelineEvent({
      workspaceId,
      dealId: id,
      type: "deleted",
      payloadJson: { title: deal.title, deletedAt: now.toISOString() },
    })

    await invalidateDealCaches(workspaceId, [id], [deal.pipelineId])
  }

  async resolveBulkAccessRows(workspaceId: string, ids: string[]): Promise<BulkDealRow[]> {
    return repository.findBulkAccessRows(workspaceId, ids)
  }

  async bulkDelete(workspaceId: string, dealIds: string[], userId: string) {
    const now = new Date()
    await repository.softDeleteManyDealsCascade(workspaceId, dealIds, now)

    await createAuditLog({
      action: AuditAction.DELETE,
      entityType: "deal",
      entityId: "bulk",
      userId,
      workspaceId,
      payload: { ids: dealIds, count: dealIds.length },
    })

    await invalidateDealCaches(workspaceId, dealIds)

    return { count: dealIds.length }
  }

  /**
   * Bir nechta bitimni bosqichga ko'chirish: status/closedAt bosqich turidan, stageChangedAt,
   * boardOrder (ustun boshiga), orgUnit, timeline — bitta tranzaksiyada; har bir bitim uchun
   * `deal.stage_changed` (holati o'zgarsa `deal.field_changed` ham) eventi chiqariladi.
   */
  async bulkMove(auth: AuthenticatedContext, dealIds: string[], stageId: string) {
    const workspaceId = auth.workspace.id
    const scopedStage = await ensureStageScope(auth, workspaceId, stageId, "deals")
    if (scopedStage.failure) {
      throw new Error(scopedStage.failure.error)
    }

    const stage = await repository.findStageByWorkspace(scopedStage.value.id, workspaceId)
    if (!stage) {
      throw new Error("Stage not found")
    }

    const targetStatus = getEffectiveDealStatus(stage.stageType, stage.name)
    const orgUnitId =
      scopedStage.value.pipeline.orgUnitId ?? await orgStructureService.getWorkspaceRootOrgUnitId(workspaceId)
    const now = new Date()

    const moved = await repository.runDealTransaction(async (tx: TransactionClient) => {
      const deals = await tx.deal.findMany({
        where: { workspaceId, id: { in: dealIds }, deletedAt: null },
        select: { id: true, stageId: true, pipelineId: true, status: true },
        orderBy: repository.KANBAN_DEAL_ORDER_BY,
      })
      const toMove = deals.filter((deal) => deal.stageId !== stage.id)
      if (toMove.length === 0) return toMove

      for (const [index, deal] of toMove.entries()) {
        await tx.deal.updateMany({
          where: { id: deal.id, workspaceId, deletedAt: null },
          data: {
            stageId: stage.id,
            pipelineId: stage.pipelineId,
            orgUnitId,
            status: targetStatus,
            // Ustun boshida teng boardOrder'larni vaqt ajratadi: 1 ms farq o'zaro tartibni saqlaydi
            stageChangedAt: new Date(now.getTime() - index),
            boardOrder: BOARD_TOP_ORDER,
            version: { increment: 1 },
            ...resolveClosedAtTransition(deal.status, targetStatus, now),
          },
        })
      }

      await tx.timelineEvent.createMany({
        data: toMove.map((deal) => ({
          workspaceId,
          entityType: TimelineEntityType.deal,
          entityId: deal.id,
          type: "deal.stage_changed",
          payloadJson: {
            fromStageId: deal.stageId,
            toStageId: stage.id,
            fromPipelineId: deal.pipelineId,
            toPipelineId: stage.pipelineId,
            via: "bulk_move",
          },
        })),
      })

      await createAuditLog(
        {
          action: AuditAction.UPDATE,
          entityType: "deal",
          entityId: "bulk",
          userId: auth.user.id,
          workspaceId,
          payload: {
            ids: toMove.map((deal) => deal.id),
            action: "move",
            stageId: stage.id,
            pipelineId: stage.pipelineId,
            status: targetStatus,
          },
        },
        { db: tx, strict: true }
      )

      return toMove
    }, { timeout: 20_000 })

    await invalidateDealCaches(
      workspaceId,
      moved.map((deal) => deal.id),
      [stage.pipelineId, ...moved.map((deal) => deal.pipelineId)]
    )

    for (const deal of moved) {
      await emitEvent({
        name: "deal.stage_changed",
        workspaceId,
        entityType: TimelineEntityType.deal,
        entityId: deal.id,
        payload: {
          dealId: deal.id,
          fromStageId: deal.stageId,
          toStageId: stage.id,
          fromPipelineId: deal.pipelineId,
          toPipelineId: stage.pipelineId,
          actorUserId: auth.user.id,
          via: "bulk_move",
        },
      }).catch((error: unknown) => {
        logger.error({ err: error, dealId: deal.id, workspaceId }, "Failed to emit deal.stage_changed for bulk move")
      })
      if (deal.status === targetStatus) continue

      await emitEvent({
        name: "deal.field_changed",
        workspaceId,
        entityType: TimelineEntityType.deal,
        entityId: deal.id,
        payload: {
          dealId: deal.id,
          field: "status",
          from: deal.status,
          to: targetStatus,
          actorUserId: auth.user.id,
          via: "bulk_move",
        },
      }).catch((error: unknown) => {
        logger.error({ err: error, dealId: deal.id, workspaceId }, "Failed to emit deal.field_changed for bulk move")
      })
    }

    return { count: moved.length, stageId: stage.id, pipelineId: stage.pipelineId }
  }

  /**
   * Ustun ichidagi tartib: faqat boardOrder (egasi/orgUnit o'zgarmaydi).
   */
  async reorderDeals(auth: AuthenticatedContext, stageId: string, orderedIds: string[]) {
    const workspaceId = auth.workspace.id
    const scopedStage = await ensureStageScope(auth, workspaceId, stageId)
    if (scopedStage.failure) {
      throw new Error(scopedStage.failure.error)
    }

    const count = await repository.reorderDealsInStage({ workspaceId, stageId: scopedStage.value.id, orderedIds })
    await invalidateDealCaches(workspaceId, [], [scopedStage.value.pipelineId])
    return { count, stageId: scopedStage.value.id, pipelineId: scopedStage.value.pipelineId }
  }

  /** Hodisalarda faqat bosqich id'lari saqlanadi, tarixda ko'rsatish uchun ularning nomi qo'shib beriladi. */
  async getTimeline(workspaceId: string, dealId: string) {
    const events = await repository.findDealTimeline(workspaceId, dealId)
    const stageMove = (event: (typeof events)[number]) =>
      event.payloadJson as { fromStageId?: string; toStageId?: string } | null

    const stageIds = events
      .flatMap((event) => [stageMove(event)?.fromStageId, stageMove(event)?.toStageId])
      .filter((id): id is string => typeof id === "string")
    if (stageIds.length === 0) return events

    const stages = await repository.findStageNames(workspaceId, Array.from(new Set(stageIds)))
    const stageNames = new Map(stages.map((stage) => [stage.id, stage.name]))

    return events.map((event) => {
      const move = stageMove(event)
      if (!move?.fromStageId || !move.toStageId) return event
      return {
        ...event,
        payloadJson: {
          ...move,
          fromStageName: stageNames.get(move.fromStageId),
          toStageName: stageNames.get(move.toStageId),
        },
      }
    })
  }

  countExportDeals(workspaceId: string, filters: DealExportFilterInput) {
    return repository.countDealsByWhere(repository.buildDealBoardWhere({ ...filters, workspaceId }))
  }

  findExportAdmins(workspaceId: string, excludedUserId: string) {
    return repository.findExportAdmins(workspaceId, excludedUserId)
  }

  async notifyExportAdmins(workspaceId: string, adminUserIds: string[], body: string) {
    if (adminUserIds.length === 0) {
      return
    }

    await createNotifications(
      adminUserIds.map((userId) => ({
        userId,
        workspaceId,
        type: "security_alert",
        title: "Large Data Export",
        body,
        link: "/admin/audit",
      }))
    )
  }

  /** Kanban bilan bir xil where-builder (pipeline/stage/owner/status/sana/manba/qidiruv) */
  createExportQuery(workspaceId: string, filters: DealExportFilterInput): Prisma.DealWhereInput {
    return repository.buildDealBoardWhere({ ...filters, workspaceId })
  }
}

export const dealManagementService = new DealManagementService()
