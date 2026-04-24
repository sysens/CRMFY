import { Prisma } from "@prisma/client"
import { CustomFieldEntityType, TimelineEntityType } from "@/lib/shared/prisma-enums"

import type { AuthenticatedContext } from "@/lib/server/api-handler"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { invalidateDealCache } from "@/lib/server/cache"
import {
  assertRequiredCustomFields,
  type CustomFieldValueInput,
  upsertCustomFieldValues,
} from "@/lib/server/custom-fields"
import {
  resolveEducationPreference,
  resolveServiceTypeContext,
} from "@/lib/server/entity-preferences"
import { emitEvent, recordTimelineEvent } from "@/lib/server/events"
import { ensureLeadSource, getLeadSourceByIdOrSlug, slugifyLeadSource } from "@/lib/server/lead-sources"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import * as repository from "@/lib/server/services/deal/deal.repository"
import { ensureStageScope } from "@/lib/server/pipeline-scope"
import { getStatusFromStageType, isClosingStatus } from "@/lib/server/services/deal/deal.enums"
import { serializeDeal } from "@/lib/server/services/deal/deal.serializer"
import { dealService } from "@/lib/server/services/deal/deal.service"
import { DealStatus } from "@/lib/server/services/deal/deal.enums"
import { isSupportedCurrencyInput, normalizeCurrencyForStorage } from "@/lib/currency"
import { orgStructureService } from "@/lib/server/services/org-structure"
import { isSellerRoleName } from "@/lib/shared/business-rules"
import { Role } from "@/lib/shared/workspace-role"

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
  status?: string
  leadSource?: string | null
  leadSourceId?: string | null
  customFields?: CustomFieldValueInput[]
}

type BulkDealRow = {
  id: string
  ownerId: string | null
}

type DealExportFilterInput = {
  pipelineId?: string
  branchId?: string
  stageId?: string
  leadSourceId?: string
  search?: string
  showClosed?: boolean
  createdAtFilter?: { gte: Date; lte: Date }
  ownerScope?: string
}

const INSENSITIVE_MODE = "insensitive" as const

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

async function ensureDealOwnerTargetAllowed(workspaceId: string, userId: string): Promise<void> {
  const membership = await repository.findWorkspaceMember(workspaceId, userId)
  if (!membership) {
    throw new Error("Owner not in workspace")
  }

  if (membership.role === Role.admin) {
    return
  }

  const customRoleName = membership.customRole?.name ?? ""
  if (!isSellerRoleName(customRoleName)) {
    throw new Error("Deal owner must be Sotuvchi")
  }
}

async function resolveWorkspaceMemberOrgUnitId(workspaceId: string, userId: string): Promise<string | null> {
  const member = await repository.findWorkspaceMember(workspaceId, userId)
  if (member?.orgUnitId) {
    return member.orgUnitId
  }

  return orgStructureService.getWorkspaceRootOrgUnitId(workspaceId)
}

function buildDealExportWhere(workspaceId: string, filters: DealExportFilterInput) {
  return {
    workspaceId,
    deletedAt: null,
    ...(filters.ownerScope ? { ownerId: filters.ownerScope } : {}),
    ...(filters.pipelineId ? { pipelineId: filters.pipelineId } : {}),
    ...(filters.branchId ? { branchId: filters.branchId } : {}),
    ...(filters.stageId ? { stageId: filters.stageId } : {}),
    ...(filters.leadSourceId ? { contact: { is: { leadSourceId: filters.leadSourceId } } } : {}),
    ...(filters.createdAtFilter ? { createdAt: filters.createdAtFilter } : {}),
    ...(filters.showClosed === false ? { stage: { stageType: "normal" } } : {}),
    ...(filters.search
      ? {
          OR: [
            { title: { contains: filters.search, mode: INSENSITIVE_MODE } },
            { contact: { is: { name: { contains: filters.search, mode: INSENSITIVE_MODE } } } },
            { contact: { is: { email: { contains: filters.search, mode: INSENSITIVE_MODE } } } },
            { contact: { is: { phone: { contains: filters.search, mode: INSENSITIVE_MODE } } } },
            { owner: { is: { name: { contains: filters.search, mode: INSENSITIVE_MODE } } } },
            { owner: { is: { email: { contains: filters.search, mode: INSENSITIVE_MODE } } } },
          ],
        }
      : {}),
  } satisfies Prisma.DealWhereInput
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

    const scopedStage = await ensureStageScope(auth, workspaceId, input.stageId)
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

    let contactId = input.contactId
    if (input.contactId) {
      const contact = await repository.findContact(workspaceId, input.contactId)
      if (!contact) {
        throw new Error("Contact not found")
      }
    } else if (input.contactName?.trim()) {
      const contact = await repository.createContact({
        workspaceId,
        name: input.contactName.trim(),
        serviceTypeId: serviceType.id,
        universityId: educationPreference.universityId,
        facultyId: educationPreference.facultyId,
        programId: educationPreference.programId,
      })
      contactId = contact.id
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
    if (input.ownerId) {
      await ensureDealOwnerTargetAllowed(workspaceId, input.ownerId)
    }
    await ensureWorkspaceMemberExists(workspaceId, ownerId)
    const orgUnitId = scopedStage.value.pipeline.orgUnitId ?? await resolveWorkspaceMemberOrgUnitId(workspaceId, ownerId)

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

    const initialStatus = getStatusFromStageType(stage.stageType)

    const nextBoardOrder = (await repository.findMaxBoardOrderForStage(workspaceId, stage.id)) + 1
    const deal = await repository.createDealSummary({
      workspaceId,
      pipelineId: input.pipelineId,
      stageId: stage.id,
      orgUnitId,
      contactId,
      ownerId,
      serviceTypeId: serviceType.id,
      universityId: educationPreference.universityId,
      facultyId: educationPreference.facultyId,
      programId: educationPreference.programId,
      title: input.title.charAt(0).toUpperCase() + input.title.slice(1),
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
      boardOrder: nextBoardOrder,
      ...(isClosingStatus(initialStatus) ? { closedAt: new Date() } : {}),
    })

    if ((input.customFields?.length ?? 0) > 0) {
      await upsertCustomFieldValues({
        workspaceId,
        entityType: CustomFieldEntityType.deal,
        entityId: deal.id,
        values: input.customFields ?? [],
        serviceTypeKey: serviceType.key,
      })
    }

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
      payload: { pipelineId: deal.pipelineId, stageId: deal.stageId, leadSourceId: deal.leadSourceId },
    })

    await invalidateDealCache(deal.id, workspaceId)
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
      throw new Error("Conflict: Deal was modified by another user")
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
        })
      : {
          universityId: deal.universityId ?? null,
          facultyId: deal.facultyId ?? null,
          programId: deal.programId ?? null,
        }

    await assertRequiredCustomFields({
      workspaceId,
      entityType: CustomFieldEntityType.deal,
      entityId: deal.id,
      values: input.customFields ?? [],
      serviceTypeKey: serviceType.key,
    })

    const data: Prisma.DealUpdateInput = {
      version: { increment: 1 },
    }

    let targetStageId = deal.stageId
    let targetPipelineId = deal.pipelineId
    let targetStatus = deal.status
    let targetOrgUnitId = deal.orgUnitId ?? null

    if (input.stageId) {
      const scopedStage = await ensureStageScope(auth, workspaceId, input.stageId)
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
      targetStatus = getStatusFromStageType(stage.stageType)
      targetOrgUnitId = scopedStage.value.pipeline.orgUnitId ?? targetOrgUnitId
    } else if (input.pipelineId && input.pipelineId !== deal.pipelineId) {
      throw new Error("Provide a stage in the target pipeline")
    }

    if (input.contactId !== undefined) {
      if (input.contactId === null) {
        data.contact = { disconnect: true }
      } else {
        const contact = await repository.findContact(workspaceId, input.contactId)
        if (!contact) {
          throw new Error("Contact not found")
        }
        data.contact = { connect: { id: contact.id } }
      }
    }

    if (input.ownerId !== undefined) {
      const canEditAllDeals = await hasPermissionForAuth(auth, "deals:edit_all")
      if (!canEditAllDeals && input.ownerId !== auth.user.id) {
        throw new Error("Siz faqat o'zingizga biriktirilgan bitimni tanlashingiz mumkin")
      }
      if (input.ownerId === null) {
        data.owner = { disconnect: true }
      } else {
        await ensureWorkspaceMemberExists(workspaceId, input.ownerId)
        data.owner = { connect: { id: input.ownerId } }
        targetOrgUnitId = await resolveWorkspaceMemberOrgUnitId(workspaceId, input.ownerId)
      }
    } else if (deal.ownerId == null) {
      data.owner = { connect: { id: auth.user.id } }
      targetOrgUnitId = await resolveWorkspaceMemberOrgUnitId(workspaceId, auth.user.id)
    }

    if (input.leadSourceId) {
      const source = await getLeadSourceByIdOrSlug(workspaceId, input.leadSourceId)
      if (!source) {
        throw new Error("Lead source not found")
      }
      data.leadSource = source.slug
      data.leadSourceRef = { connect: { id: source.id } }
    } else if (input.leadSource !== undefined) {
      data.leadSource = input.leadSource === null ? null : slugifyLeadSource(input.leadSource)
    }

    if (input.status !== undefined && input.status !== targetStatus) {
      data.status = input.status
    } else if (targetStatus !== deal.status) {
      data.status = targetStatus
    }

    if (typeof data.status === "string") {
      data.closedAt = isClosingStatus(data.status) ? new Date() : data.status === DealStatus.OPEN ? null : undefined
    }

    let stageChanged = false
    if (targetStageId !== deal.stageId || targetPipelineId !== deal.pipelineId) {
      const nextBoardOrder =
        input.boardOrder !== undefined
          ? input.boardOrder
          : (await repository.findMaxBoardOrderForStage(workspaceId, targetStageId)) + 1
      data.stage = { connect: { id: targetStageId } }
      data.pipeline = { connect: { id: targetPipelineId } }
      data.stageChangedAt = new Date()
      data.boardOrder = nextBoardOrder
      stageChanged = true
    }

    if (input.boardOrder !== undefined && !stageChanged) {
      data.boardOrder = input.boardOrder
    }
    if (input.serviceTypeId !== undefined) {
      data.serviceType = { connect: { id: serviceType.id } }
    }
    if (hasEducationInput) {
      data.university = educationPreference.universityId
        ? { connect: { id: educationPreference.universityId } }
        : { disconnect: true }
      data.faculty = educationPreference.facultyId
        ? { connect: { id: educationPreference.facultyId } }
        : { disconnect: true }
      data.program = educationPreference.programId
        ? { connect: { id: educationPreference.programId } }
        : { disconnect: true }
    }
    if (input.title) data.title = input.title
    if (input.valueCents !== undefined) data.valueCents = input.valueCents
    if (input.currency) data.currency = normalizeCurrencyForStorage(input.currency)
    if (targetOrgUnitId) {
      data.orgUnit = { connect: { id: targetOrgUnitId } }
    } else {
      data.orgUnit = { disconnect: true }
    }

    await repository.updateDealWithInput(deal.id, workspaceId, data)
    await createAuditLog({
      action: AuditAction.UPDATE,
      entityType: "deal",
      entityId: deal.id,
      payload: data,
      userId: auth.user.id,
      workspaceId,
    })

    if ((input.customFields?.length ?? 0) > 0) {
      await upsertCustomFieldValues({
        workspaceId,
        entityType: CustomFieldEntityType.deal,
        entityId: deal.id,
        values: input.customFields ?? [],
        serviceTypeKey: serviceType.key,
      })
    }

    if (stageChanged) {
      await recordTimelineEvent({
        workspaceId,
        entityType: TimelineEntityType.deal,
        entityId: deal.id,
        type: "deal.stage_changed",
        payload: {
          fromStageId: deal.stageId,
          toStageId: targetStageId,
          fromPipelineId: deal.pipelineId,
          toPipelineId: targetPipelineId,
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

    return { count: dealIds.length }
  }

  async bulkMove(auth: AuthenticatedContext, dealIds: string[], stageId: string) {
    const scopedStage = await ensureStageScope(auth, auth.workspace.id, stageId)
    if (scopedStage.failure) {
      throw new Error(scopedStage.failure.error)
    }

    await repository.bulkUpdateDeals(auth.workspace.id, dealIds, {
      stageId: scopedStage.value.id,
      pipelineId: scopedStage.value.pipelineId,
      orgUnitId: scopedStage.value.pipeline.orgUnitId ?? await orgStructureService.getWorkspaceRootOrgUnitId(auth.workspace.id),
    })

    await createAuditLog({
      action: AuditAction.UPDATE,
      entityType: "deal",
      entityId: "bulk",
      userId: auth.user.id,
      workspaceId: auth.workspace.id,
      payload: {
        ids: dealIds,
        action: "move",
        stageId: scopedStage.value.id,
        pipelineId: scopedStage.value.pipelineId,
      },
    })

    return { count: dealIds.length, stageId: scopedStage.value.id, pipelineId: scopedStage.value.pipelineId }
  }

  async getTimeline(workspaceId: string, dealId: string) {
    return repository.findDealTimeline(workspaceId, dealId)
  }

  countExportDeals(workspaceId: string, filters: DealExportFilterInput) {
    return repository.countDealsByWhere(buildDealExportWhere(workspaceId, filters))
  }

  findExportAdmins(workspaceId: string, excludedUserId: string) {
    return repository.findExportAdmins(workspaceId, excludedUserId)
  }

  async notifyExportAdmins(workspaceId: string, adminUserIds: string[], body: string) {
    if (adminUserIds.length === 0) {
      return
    }

    await repository.createNotifications(
      adminUserIds.map((userId) => ({
        userId,
        workspaceId,
        type: "security_alert",
        title: "Large Data Export",
        body,
      }))
    )
  }

  createExportQuery(workspaceId: string, filters: DealExportFilterInput) {
    return buildDealExportWhere(workspaceId, filters)
  }
}

export const dealManagementService = new DealManagementService()
