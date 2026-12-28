import { CustomFieldEntityType, Provider, TimelineEntityType } from "@/lib/shared/prisma-enums"

import type { AuthenticatedContext } from "@/lib/server/api-handler"
import { bumpDashboardCacheVersion } from "@/lib/server/cache"
import {
  findContactByIdentifiers,
  getWorkspacePhoneCountry,
  IdentityConflictError,
  upsertIdentitiesForContact,
} from "@/lib/server/contacts"
import {
  assertRequiredCustomFields,
  type CustomFieldValueInput,
  upsertCustomFieldValues,
} from "@/lib/server/custom-fields"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import {
  resolveEducationPreference,
  resolveServiceTypeContext,
} from "@/lib/server/entity-preferences"
import { emitEvent, LEAD_STATUS_CHANGED_EVENT, recordTimelineEvent } from "@/lib/server/events"
import { logger } from "@/lib/server/logger"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { ensureStageScope } from "@/lib/server/pipeline-scope"
import { broadcastRealtime } from "@/lib/server/realtime"
import { sanitizeEmail, sanitizePlainText } from "@/lib/server/sanitize"
import { isValidLeadStage, normalizeLeadStageId } from "@/lib/server/lead-stages"
import * as repository from "@/lib/server/services/lead.repository"
import { leadService } from "@/lib/server/services/lead.service"
import { canAccessLead } from "@/lib/server/services/lead-access"
import { orgStructureService } from "@/lib/server/services/org-structure"
import { findStageByWorkspace } from "@/lib/server/services/deal/deal.repository"
import { isClosingStatus } from "@/lib/server/services/deal/deal.enums"
import { invalidateDealCaches } from "@/lib/server/services/deal/deal.service"
import { assertMemberCanOwnEntity } from "@/lib/server/services/deal/owner-eligibility"
import { getEffectiveDealStatus } from "@/lib/server/services/deal/stage-status"
import { normalizePhoneNumber } from "@/lib/shared/phone"

export const LEAD_ALREADY_CONVERTED_ERROR = "Lid allaqachon bitimga aylantirilgan"
export const LEAD_CONVERSION_REQUIRED_ERROR =
  "Lidni bitimga o'tkazish uchun \"Bitimga o'tkazish\" (konvertatsiya) amalidan foydalaning"
export const LEAD_REORDER_FORBIDDEN_ERROR = "Forbidden: No access to one or more leads"

const CONVERTED_STATUS = "CONVERTED"

export interface LeadManualCreateInput {
  title?: string | null
  firstName?: string | null
  lastName?: string | null
  name?: string | null
  username?: string | null
  phone?: string | null
  email?: string | null
  serviceTypeId?: string | null
  universityId?: string | null
  facultyId?: string | null
  programId?: string | null
  leadSourceId?: string | null
  ownerId?: string | null
  status?: string
  customFields?: CustomFieldValueInput[]
}

export interface LeadManualUpdateInput {
  status?: string
  title?: string
  firstName?: string | null
  lastName?: string | null
  name?: string
  phone?: string
  email?: string | null
  boardOrder?: number
  serviceTypeId?: string | null
  universityId?: string | null
  facultyId?: string | null
  programId?: string | null
  ownerId?: string
  leadSourceId?: string | null
  customFields?: CustomFieldValueInput[]
}

interface LeadStageValidationOptions {
  stagePipelineId?: string | null
}

interface ExistingLeadDetails {
  id: string
  status: string
  ownerId: string | null
  orgUnitId: string | null
  serviceTypeId: string | null
  universityId: string | null
  facultyId: string | null
  programId: string | null
}

function resolveProviderFromLeadSourceSlug(slug: string | null | undefined): Provider | null {
  switch (slug?.trim().toLowerCase()) {
    case "telegram":
      return Provider.telegram
    case "whatsapp":
      return Provider.whatsapp
    case "instagram":
      return Provider.instagram
    case "facebook":
      return Provider.facebook
    case "tiktok":
      return Provider.tiktok
    case "email":
      return Provider.email
    default:
      return null
  }
}

function isConvertedStatus(status: string | null | undefined): boolean {
  return normalizeLeadStageId(status) === CONVERTED_STATUS
}

function cleanOptionalText(value: string | null | undefined): string | null {
  if (!value) return null
  const cleaned = sanitizePlainText(value, 255)
  return cleaned || null
}

async function ensureWorkspaceMemberExists(workspaceId: string, userId: string): Promise<void> {
  const membership = await repository.findWorkspaceMember(workspaceId, userId)

  if (!membership) {
    throw new Error("Owner not in workspace")
  }
}

async function resolveWorkspaceMemberOrgUnitId(workspaceId: string, userId: string): Promise<string | null> {
  const membership = await repository.findWorkspaceMember(workspaceId, userId)
  if (membership?.orgUnitId) {
    return membership.orgUnitId
  }

  return orgStructureService.getWorkspaceRootOrgUnitId(workspaceId)
}

async function resolveLeadSource(workspaceId: string, leadSourceId: string | null | undefined) {
  if (!leadSourceId) {
    return null
  }

  const leadSource = await repository.findLeadSourceForWorkspace(workspaceId, leadSourceId)

  if (!leadSource) {
    throw new Error("Lead source not found")
  }

  return leadSource
}

/** Lidga asoslangan dashboard raqamlari darhol yangilanishi uchun (xato — so'rovni to'xtatmaydi) */
async function bumpDashboardCacheSafe(workspaceId: string) {
  try {
    await bumpDashboardCacheVersion(workspaceId)
  } catch (error) {
    logger.warn({ err: error, workspaceId }, "[leads] dashboard cache version bump failed")
  }
}

async function broadcastLeadUpdated(
  workspaceId: string,
  payload: {
    leadId: string
    status: string
    ownerId: string | null
    previousStatus: string | null
    previousOwnerId: string | null
  }
) {
  try {
    await broadcastRealtime(workspaceId, {
      type: "lead.updated",
      payload: { ...payload, sourceTs: Date.now() },
    })
  } catch (error) {
    logger.warn({ err: error, workspaceId, leadId: payload.leadId }, "[leads] realtime lead.updated broadcast failed")
  }
}

async function emitLeadStatusChanged(params: {
  workspaceId: string
  leadId: string
  fromStatus: string | null
  toStatus: string
  actorUserId: string | null
}) {
  await emitEvent({
    name: LEAD_STATUS_CHANGED_EVENT,
    workspaceId: params.workspaceId,
    entityType: TimelineEntityType.lead,
    entityId: params.leadId,
    payload: {
      workspaceId: params.workspaceId,
      leadId: params.leadId,
      fromStatus: params.fromStatus,
      toStatus: params.toStatus,
      actorUserId: params.actorUserId,
    },
  })
}

export class LeadManagementService {
  async createLead(
    auth: AuthenticatedContext,
    input: LeadManualCreateInput,
    options: LeadStageValidationOptions = {}
  ) {
    const workspaceId = auth.workspace.id
    const customFields = input.customFields ?? []
    // Xom matn saqlanadi (HTML-encode emas) — React o'zi escape qiladi
    const sanitizedFirstName = cleanOptionalText(input.firstName)
    const sanitizedLastName = cleanOptionalText(input.lastName)
    const sanitizedLegacyName = cleanOptionalText(input.name)
    const sanitizedTitle = cleanOptionalText(input.title)
    const sanitizedUsername = input.username?.trim() || null
    const phoneCountry = await getWorkspacePhoneCountry(workspaceId)
    const sanitizedPhone = normalizePhoneNumber(input.phone, { defaultCountry: phoneCountry })
    const sanitizedEmail = input.email ? sanitizeEmail(input.email) : null
    const fullName = [sanitizedFirstName, sanitizedLastName].filter(Boolean).join(" ").trim() || sanitizedLegacyName
    const normalizedStatus =
      typeof input.status === "string"
        ? normalizeLeadStageId(input.status) ?? input.status.trim()
        : undefined

    if (normalizedStatus && isConvertedStatus(normalizedStatus)) {
      throw new Error(LEAD_CONVERSION_REQUIRED_ERROR)
    }
    if (normalizedStatus && !(await isValidLeadStage(workspaceId, normalizedStatus, { pipelineId: options.stagePipelineId }))) {
      throw new Error("Lead bosqichi topilmadi")
    }

    const requestedOwnerId = typeof input.ownerId === "string" && input.ownerId.trim() ? input.ownerId : undefined
    const canEditAllLeads = await hasPermissionForAuth(auth, "leads:edit_all")
    if (!canEditAllLeads && requestedOwnerId && requestedOwnerId !== auth.user.id) {
      throw new Error("Siz faqat o'zingizga biriktiriladigan lid yarata olasiz")
    }

    const finalOwnerId = canEditAllLeads ? requestedOwnerId || auth.user.id : auth.user.id
    if (finalOwnerId !== auth.user.id) {
      // Rol NOMI ("Operator") emas — leads:edit/view ruxsati bo'yicha
      await assertMemberCanOwnEntity(workspaceId, finalOwnerId, "leads")
    } else {
      await ensureWorkspaceMemberExists(workspaceId, finalOwnerId)
    }
    const orgUnitId = await resolveWorkspaceMemberOrgUnitId(workspaceId, finalOwnerId)

    const scopedLeadSource = await resolveLeadSource(workspaceId, input.leadSourceId)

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

    await assertRequiredCustomFields({
      workspaceId,
      entityType: CustomFieldEntityType.lead,
      values: customFields,
      serviceTypeKey: serviceType.key,
    })

    const identityProvider = resolveProviderFromLeadSourceSlug(scopedLeadSource?.slug)
    const identities =
      identityProvider && sanitizedUsername
        ? [
            {
              provider: identityProvider,
              externalId: `username:${sanitizedUsername.toLowerCase()}`,
              username: sanitizedUsername,
            },
          ]
        : []

    const createdLead = await repository.runLeadTransaction(async (tx: TransactionClient) => {
      let contactId: string | null = null

      if (sanitizedPhone || sanitizedEmail || identities.length > 0) {
        const matchedContact = await findContactByIdentifiers({
          workspaceId,
          phone: sanitizedPhone,
          email: sanitizedEmail,
          identities,
          db: tx,
          defaultCountry: phoneCountry,
        })

        if (matchedContact) {
          contactId = matchedContact.id

          await tx.contact.update({
            where: { id: matchedContact.id, workspaceId },
            data: {
              ...(matchedContact.name ? {} : { name: fullName || sanitizedTitle || null }),
              ...(matchedContact.phone ? {} : { phone: sanitizedPhone }),
              ...(matchedContact.email ? {} : { email: sanitizedEmail }),
              ...(matchedContact.ownerId ? {} : { ownerId: finalOwnerId }),
              ...(matchedContact.leadSourceId ? {} : { leadSourceId: scopedLeadSource?.id }),
              ...(matchedContact.serviceTypeId ? {} : { serviceTypeId: serviceType.id }),
              ...(matchedContact.universityId ? {} : { universityId: educationPreference.universityId }),
              ...(matchedContact.facultyId ? {} : { facultyId: educationPreference.facultyId }),
              ...(matchedContact.programId ? {} : { programId: educationPreference.programId }),
            },
          })
        } else {
          const createdContact = await tx.contact.create({
            data: {
              workspaceId,
              ownerId: finalOwnerId,
              name: fullName || sanitizedTitle || null,
              phone: sanitizedPhone,
              email: sanitizedEmail,
              leadSourceId: scopedLeadSource?.id,
              serviceTypeId: serviceType.id,
              universityId: educationPreference.universityId,
              facultyId: educationPreference.facultyId,
              programId: educationPreference.programId,
            },
            select: { id: true },
          })
          contactId = createdContact.id
        }

        if (contactId && identities.length > 0) {
          await upsertIdentitiesForContact(workspaceId, contactId, identities, tx)
        }
      }

      const lead = await leadService.create({
        workspaceId,
        contactId,
        title: sanitizedTitle,
        firstName: sanitizedFirstName,
        lastName: sanitizedLastName,
        name: fullName || null,
        phone: sanitizedPhone,
        email: sanitizedEmail,
        serviceTypeId: serviceType.id,
        universityId: educationPreference.universityId,
        facultyId: educationPreference.facultyId,
        programId: educationPreference.programId,
        leadSourceId: scopedLeadSource?.id,
        ownerId: finalOwnerId,
        orgUnitId,
        status: normalizedStatus,
      }, tx, { skipLogging: true })

      if (customFields.length > 0) {
        await upsertCustomFieldValues({
          workspaceId,
          entityType: CustomFieldEntityType.lead,
          entityId: lead.id,
          values: customFields,
          serviceTypeKey: serviceType.key,
          db: tx,
        })
      }

      return lead
    })

    await bumpDashboardCacheSafe(workspaceId)

    // Avtomatlashtirish (round-robin, robotlar) va realtime uchun — inbox bridge bilan bir xil
    await emitEvent({
      name: "lead.created",
      workspaceId,
      entityType: TimelineEntityType.lead,
      entityId: createdLead.id,
      payload: {
        leadId: createdLead.id,
        source: "manual",
        status: createdLead.status,
        contactId: createdLead.contactId ?? null,
        actorUserId: auth.user.id,
      },
    })
    try {
      await broadcastRealtime(workspaceId, {
        type: "lead.created",
        payload: {
          leadId: createdLead.id,
          source: "manual",
          status: createdLead.status,
          ownerId: createdLead.ownerId ?? null,
          sourceTs: Date.now(),
        },
      })
    } catch (error) {
      logger.warn({ err: error, workspaceId, leadId: createdLead.id }, "[leads] realtime lead.created broadcast failed")
    }

    return createdLead
  }

  async updateLead(
    auth: AuthenticatedContext,
    id: string,
    input: LeadManualUpdateInput,
    options: LeadStageValidationOptions = {}
  ) {
    const workspaceId = auth.workspace.id
    const existingLead = (await leadService.findById(id, workspaceId)) as ExistingLeadDetails | null
    if (!existingLead) {
      throw new Error("Lead not found")
    }

    const canEditAll = await hasPermissionForAuth(auth, "leads:edit_all")
    if (!canEditAll && input.ownerId && input.ownerId !== auth.user.id) {
      throw new Error("Siz lidni boshqa xodimga o'tkaza olmaysiz")
    }

    const sanitizedTitle = input.title !== undefined ? sanitizePlainText(input.title, 255) : undefined
    const sanitizedFirstName = input.firstName !== undefined ? cleanOptionalText(input.firstName) : undefined
    const sanitizedLastName = input.lastName !== undefined ? cleanOptionalText(input.lastName) : undefined
    const sanitizedName = input.name !== undefined ? sanitizePlainText(input.name, 255) : undefined
    const derivedName =
      input.firstName !== undefined || input.lastName !== undefined
        ? ([sanitizedFirstName, sanitizedLastName].filter(Boolean).join(" ").trim() || null)
        : undefined
    const sanitizedPhone =
      input.phone !== undefined
        ? normalizePhoneNumber(input.phone, { defaultCountry: await getWorkspacePhoneCountry(workspaceId) })
        : undefined
    const sanitizedEmail = input.email !== undefined && input.email !== null ? sanitizeEmail(input.email) : input.email
    const normalizedStatus = input.status !== undefined ? normalizeLeadStageId(input.status) ?? input.status.trim() : undefined
    const statusChanging =
      normalizedStatus !== undefined &&
      normalizedStatus !== (normalizeLeadStageId(existingLead.status) ?? existingLead.status)

    if (statusChanging && isConvertedStatus(normalizedStatus)) {
      // Statusni qo'lda CONVERTED qilish bitim yaratmasdi — faqat konvertatsiya orqali
      throw new Error(LEAD_CONVERSION_REQUIRED_ERROR)
    }
    if (normalizedStatus && !(await isValidLeadStage(workspaceId, normalizedStatus, { pipelineId: options.stagePipelineId }))) {
      throw new Error("Lead bosqichi topilmadi")
    }

    await resolveLeadSource(workspaceId, input.leadSourceId)

    const serviceType = await resolveServiceTypeContext({
      workspaceId,
      serviceTypeId: input.serviceTypeId,
      fallbackServiceTypeId: input.serviceTypeId === undefined ? existingLead.serviceTypeId : null,
    })

    const hasEducationInput =
      input.universityId !== undefined ||
      input.facultyId !== undefined ||
      input.programId !== undefined

    const educationPreference = hasEducationInput
      ? await resolveEducationPreference({
          workspaceId,
          universityId: input.universityId,
          facultyId: input.facultyId,
          programId: input.programId,
        })
      : null

    if (input.customFields) {
      await assertRequiredCustomFields({
        workspaceId,
        entityType: CustomFieldEntityType.lead,
        entityId: id,
        values: input.customFields,
        serviceTypeKey: serviceType.key,
      })
    }

    const isBoardOrderOnly =
      input.boardOrder !== undefined &&
      Object.entries(input).every(([key, value]) => key === "boardOrder" || value === undefined)

    // Egasi: aniq ko'rsatilgan bo'lsa (ruxsat bilan) yoki egasiz lidni haqiqiy tahrir qilgan xodim.
    // Tartiblash (boardOrder) hech qachon egalikni o'zgartirmaydi.
    let nextOwnerId: string | undefined
    if (canEditAll && input.ownerId) {
      nextOwnerId = input.ownerId
    } else if (!canEditAll && input.ownerId === auth.user.id) {
      nextOwnerId = auth.user.id
    } else if (existingLead.ownerId == null && !isBoardOrderOnly) {
      nextOwnerId = auth.user.id
    }
    const ownerChanged = nextOwnerId !== undefined && nextOwnerId !== existingLead.ownerId
    if (ownerChanged && nextOwnerId) {
      if (nextOwnerId === auth.user.id) {
        await ensureWorkspaceMemberExists(workspaceId, nextOwnerId)
      } else {
        await assertMemberCanOwnEntity(workspaceId, nextOwnerId, "leads")
      }
    }
    // orgUnit faqat egasi o'zgarganda qayta hisoblanadi (tartiblash/oddiy tahrirda emas)
    const orgUnitId = ownerChanged && nextOwnerId
      ? await resolveWorkspaceMemberOrgUnitId(workspaceId, nextOwnerId)
      : undefined

    const updateInput = {
      status: normalizedStatus,
      title: sanitizedTitle,
      firstName: sanitizedFirstName,
      lastName: sanitizedLastName,
      name: derivedName ?? sanitizedName,
      phone: sanitizedPhone,
      email: sanitizedEmail,
      boardOrder: input.boardOrder,
      leadSourceId: input.leadSourceId,
      ownerId: ownerChanged ? nextOwnerId : undefined,
      orgUnitId,
      serviceTypeId: input.serviceTypeId !== undefined ? serviceType.id : undefined,
      universityId: educationPreference ? educationPreference.universityId : undefined,
      facultyId: educationPreference ? educationPreference.facultyId : undefined,
      programId: educationPreference ? educationPreference.programId : undefined,
    }

    const lead = await leadService.update(id, workspaceId, updateInput)
    if (input.customFields) {
      await upsertCustomFieldValues({
        workspaceId,
        entityType: CustomFieldEntityType.lead,
        entityId: id,
        values: input.customFields,
        serviceTypeKey: serviceType.key,
      })
    }

    if (statusChanging || ownerChanged) {
      await bumpDashboardCacheSafe(workspaceId)
    }

    if (statusChanging && normalizedStatus) {
      await emitLeadStatusChanged({
        workspaceId,
        leadId: id,
        fromStatus: existingLead.status,
        toStatus: lead.status,
        actorUserId: auth.user.id,
      })
    }

    await broadcastLeadUpdated(workspaceId, {
      leadId: id,
      status: lead.status,
      ownerId: lead.ownerId ?? null,
      previousStatus: existingLead.status,
      previousOwnerId: existingLead.ownerId,
    })

    return lead
  }

  async convertLead(
    auth: AuthenticatedContext,
    id: string,
    pipelineId: string,
    stageId: string,
    ownerId: string | null = null
  ) {
    const workspaceId = auth.workspace.id
    const scopedStage = await ensureStageScope(auth, workspaceId, stageId)
    if (scopedStage.failure) {
      throw new Error(scopedStage.failure.error)
    }
    if (scopedStage.value.pipelineId !== pipelineId) {
      throw new Error("Stage does not belong to pipeline")
    }
    const stage = await findStageByWorkspace(scopedStage.value.id, workspaceId)
    if (!stage) {
      throw new Error("Stage not found")
    }

    const lead = await repository.findLeadForConversion(id, workspaceId)

    if (!lead) {
      throw new Error("Lead not found")
    }
    if (isConvertedStatus(lead.status)) {
      throw new Error(LEAD_ALREADY_CONVERTED_ERROR)
    }

    const requestedOwnerId = ownerId?.trim() || null
    if (requestedOwnerId && requestedOwnerId !== auth.user.id) {
      // Rol NOMI ("Sotuvchi") emas — deals:edit/view ruxsati bo'yicha
      await assertMemberCanOwnEntity(workspaceId, requestedOwnerId, "deals")
    }

    const availableOwnerId = requestedOwnerId || lead.ownerId || auth.user.id
    const ownerMembership = await repository.findWorkspaceMember(workspaceId, availableOwnerId)
    const finalOwnerId = ownerMembership ? availableOwnerId : auth.user.id
    const fallbackOrgUnitId = await resolveWorkspaceMemberOrgUnitId(workspaceId, finalOwnerId)
    const targetOrgUnitId = scopedStage.value.pipeline.orgUnitId ?? lead.orgUnitId ?? fallbackOrgUnitId
    const dealStatus = getEffectiveDealStatus(stage.stageType, stage.name)
    const phoneCountry = await getWorkspacePhoneCountry(workspaceId)
    const now = new Date()

    const deal = await repository.runLeadTransaction(async (tx: TransactionClient) => {
      // Atomik himoya: parallel/takroriy so'rov ikkinchi bitim yarata olmaydi
      const claimed = await repository.claimLeadConversion(workspaceId, lead.id, tx)
      if (claimed !== 1) {
        throw new Error(LEAD_ALREADY_CONVERTED_ERROR)
      }

      let contactId = lead.contactId

      if (!contactId && (lead.phone || lead.email)) {
        // Kontakt identifikator matcher (soft-delete qilinganlarni hisobga olmaydi)
        const existingContact = await findContactByIdentifiers({
          workspaceId,
          phone: lead.phone,
          email: lead.email,
          db: tx,
          defaultCountry: phoneCountry,
        })

        if (existingContact) {
          contactId = existingContact.id
        } else {
          const newContact = await repository.createConversionContact(
            {
              workspaceId,
              name: lead.name || lead.title,
              phone: normalizePhoneNumber(lead.phone, { defaultCountry: phoneCountry }),
              email: lead.email,
              leadSourceId: lead.leadSourceId,
              ownerId: finalOwnerId,
            },
            tx
          )
          contactId = newContact.id
        }
      }

      const boardOrder = (await repository.findMaxDealBoardOrderForStage(workspaceId, stage.id, tx)) + 1
      const createdDeal = await repository.createDealFromLeadConversion(
        {
          workspaceId,
          pipelineId: scopedStage.value.pipelineId,
          stageId: stage.id,
          orgUnitId: targetOrgUnitId,
          contactId,
          leadId: lead.id,
          ownerId: finalOwnerId,
          title: lead.title || `Deal from ${lead.name || "Lead"}`,
          leadSourceId: lead.leadSourceId,
          utmSource: lead.utmSource,
          utmMedium: lead.utmMedium,
          utmCampaign: lead.utmCampaign,
          status: dealStatus,
          boardOrder,
          closedAt: isClosingStatus(dealStatus) ? now : null,
        },
        tx
      )

      await repository.relinkLeadTasksToDeal(workspaceId, lead.id, createdDeal.id, contactId, tx)
      await repository.relinkLeadNotesToDeal(workspaceId, lead.id, createdDeal.id, contactId, tx)
      await repository.relinkLeadConversationsToDeal(workspaceId, lead.id, createdDeal.id, contactId, tx)
      await repository.markLeadConverted(workspaceId, lead.id, contactId, finalOwnerId, targetOrgUnitId, tx)

      return createdDeal
    })

    // invalidateDealCaches → invalidateDealCache dashboard kesh versiyasini ham oshiradi
    await invalidateDealCaches(workspaceId, [deal.id], [deal.pipelineId])

    await recordTimelineEvent({
      workspaceId,
      entityType: TimelineEntityType.deal,
      entityId: deal.id,
      type: "deal.created",
      payload: { pipelineId: deal.pipelineId, stageId: deal.stageId, leadId: lead.id, via: "lead_conversion" },
    })

    // deal.created — avtomatlashtirish (stage robotlari, vaqtga bog'liq qoidalar) ishga tushishi uchun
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
        leadId: lead.id,
        actorUserId: auth.user.id,
        via: "lead_conversion",
      },
    })

    await emitLeadStatusChanged({
      workspaceId,
      leadId: lead.id,
      fromStatus: lead.status,
      toStatus: CONVERTED_STATUS,
      actorUserId: auth.user.id,
    })

    await broadcastLeadUpdated(workspaceId, {
      leadId: lead.id,
      status: CONVERTED_STATUS,
      ownerId: finalOwnerId,
      previousStatus: lead.status,
      previousOwnerId: lead.ownerId,
    })

    return deal
  }

  /**
   * Ustun ichidagi tartib: faqat boardOrder (egasi/orgUnit hech qachon o'zgarmaydi).
   */
  async reorderLeads(auth: AuthenticatedContext, status: string, orderedIds: string[]) {
    const workspaceId = auth.workspace.id
    const rows = await repository.findLeadAccessRows(workspaceId, orderedIds)
    if (rows.length !== orderedIds.length) {
      throw new Error("Lead not found")
    }

    for (const row of rows) {
      if (!(await canAccessLead(auth, row, "leads:edit_all"))) {
        throw new Error(LEAD_REORDER_FORBIDDEN_ERROR)
      }
    }

    const normalizedStatus = normalizeLeadStageId(status) ?? status
    const count = await repository.reorderLeadsInColumn({
      workspaceId,
      statusKeys: [normalizedStatus],
      orderedIds,
    })
    return { count }
  }

  async getTimeline(workspaceId: string, leadId: string, limit = 100) {
    return repository.findLeadTimeline(workspaceId, leadId, limit)
  }
}

export const leadManagementService = new LeadManagementService()
export { IdentityConflictError }
