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
import { invalidateEntityCache } from "@/lib/server/db/cache"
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
import { isConversionLeadStage, isValidLeadStage, normalizeLeadStageId } from "@/lib/server/lead-stages"
import { getWorkspaceDefaultCurrency } from "@/lib/server/services/analytics/workspace-time-zone"
import * as repository from "@/lib/server/services/lead.repository"
import { leadService, type LeadBoardPosition } from "@/lib/server/services/lead.service"
import { canAccessLead } from "@/lib/server/services/lead-access"
import { assignLeadLinksToOwner } from "@/lib/server/services/lead-distribution.repository"
import { orgStructureService } from "@/lib/server/services/org-structure"
import { findStageByWorkspace } from "@/lib/server/services/deal/deal.repository"
import { BOARD_TOP_ORDER, isClosingStatus } from "@/lib/server/services/deal/deal.enums"
import { invalidateDealCaches } from "@/lib/server/services/deal/deal.service"
import { assertMemberCanOwnEntity, canMemberOwnEntity } from "@/lib/server/services/deal/owner-eligibility"
import { getEffectiveDealStatus } from "@/lib/server/services/deal/stage-status"
import { isValidPhoneInput, normalizePhoneNumber } from "@/lib/shared/phone"

export const LEAD_ALREADY_CONVERTED_ERROR = "Lid allaqachon bitimga aylantirilgan"
export const LEAD_CONVERSION_REQUIRED_ERROR =
  "Lidni bitimga o'tkazish uchun \"Bitimga o'tkazish\" (konvertatsiya) amalidan foydalaning"
export const LEAD_HAS_DEAL_ERROR =
  "Bu lidning bitimi bor. Ishni bitimda davom ettiring yoki avval bitimni o'chiring"
export const LEAD_INVALID_PHONE_ERROR = "Noto'g'ri telefon formati"
export const LEAD_USERNAME_SOURCE_ERROR =
  "Username faqat messenjer manbasi bilan saqlanadi. Manba sifatida Telegram, WhatsApp, Instagram, Facebook yoki TikTok'ni tanlang"
export const LEAD_REORDER_FORBIDDEN_ERROR = "Forbidden: No access to this lead"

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
  /** Status o'zgarganda: yangi ustundagi yuqori qo'shni (null yoki berilmasa — ustun boshi) */
  afterLeadId?: string | null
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
  firstName: string | null
  lastName: string | null
  phone: string | null
  contactId: string | null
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

/** Bo'sh qiymat telefonni tozalaydi; o'qib bo'lmaydigani jimgina yo'qolmasligi uchun rad etiladi */
function parsePhoneInput(value: string | null | undefined, defaultCountry: string | null): string | null {
  if (!value?.trim()) return null
  if (!isValidPhoneInput(value, { defaultCountry })) {
    throw new Error(LEAD_INVALID_PHONE_ERROR)
  }
  return normalizePhoneNumber(value, { defaultCountry })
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

export async function broadcastLeadUpdated(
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
    const sanitizedPhone = parsePhoneInput(input.phone, phoneCountry)
    const sanitizedEmail = input.email ? sanitizeEmail(input.email) : null
    const fullName = [sanitizedFirstName, sanitizedLastName].filter(Boolean).join(" ").trim() || sanitizedLegacyName
    const normalizedStatus =
      typeof input.status === "string"
        ? normalizeLeadStageId(input.status) ?? input.status.trim()
        : undefined

    if (await isConversionLeadStage(workspaceId, normalizedStatus)) {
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
    // Mas'uli tanlangan lid "Saralanmaganlar"da qolsa, xodim uni ko'rmaydi va round-robin ham olmaydi
    const createStatus = normalizedStatus === "UNASSIGNED" && requestedOwnerId ? "NEW" : normalizedStatus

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
    if (sanitizedUsername && !identityProvider) {
      throw new Error(LEAD_USERNAME_SOURCE_ERROR)
    }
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
        status: createStatus,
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
    if (createdLead.contactId) await invalidateEntityCache("contacts", workspaceId)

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

  async deleteLead(workspaceId: string, lead: { id: string; status: string; ownerId: string | null }) {
    await leadService.delete(lead.id, workspaceId)
    // Boshqalarning doskasi kartani qayta so'raydi, topmaydi va olib tashlaydi
    await broadcastLeadUpdated(workspaceId, {
      leadId: lead.id,
      status: lead.status,
      ownerId: lead.ownerId,
      previousStatus: lead.status,
      previousOwnerId: lead.ownerId,
    })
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
    // Faqat bittasi yuborilsa, ikkinchisi saqlangan qiymatidan olinadi (null — ikkalasi ham bo'sh)
    const derivedName =
      input.firstName !== undefined || input.lastName !== undefined
        ? ([
            sanitizedFirstName === undefined ? existingLead.firstName : sanitizedFirstName,
            sanitizedLastName === undefined ? existingLead.lastName : sanitizedLastName,
          ].filter(Boolean).join(" ").trim() || null)
        : undefined
    // O'zgarmagan telefon tekshirilmaydi: eski noto'g'ri raqam qolgan maydonlarni tahrirlashga xalaqit bermasin
    const sanitizedPhone =
      input.phone !== undefined && input.phone !== (existingLead.phone ?? "")
        ? parsePhoneInput(input.phone, await getWorkspacePhoneCountry(workspaceId))
        : undefined
    const sanitizedEmail = input.email !== undefined && input.email !== null ? sanitizeEmail(input.email) : input.email
    const currentStatus = normalizeLeadStageId(existingLead.status) ?? existingLead.status
    const normalizedStatus = input.status !== undefined ? normalizeLeadStageId(input.status) ?? input.status.trim() : undefined
    const statusChanging = normalizedStatus !== undefined && normalizedStatus !== currentStatus

    if (statusChanging && (await isConversionLeadStage(workspaceId, normalizedStatus))) {
      // Statusni qo'lda CONVERTED qilish bitim yaratmasdi — faqat konvertatsiya orqali
      throw new Error(LEAD_CONVERSION_REQUIRED_ERROR)
    }
    // Qaytarilgan lid yana konvertatsiya qilinib, ikkinchi bitim ochilardi
    if (statusChanging && isConvertedStatus(currentStatus) && (await repository.leadHasLiveDeal(workspaceId, id))) {
      throw new Error(LEAD_HAS_DEAL_ERROR)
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
          current: existingLead,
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

    const isBoardOrderOnly = Object.entries(input).every(
      ([key, value]) => key === "boardOrder" || key === "afterLeadId" || value === undefined
    )

    // Egasi: aniq ko'rsatilgan bo'lsa (ruxsat bilan) yoki egasiz lidni haqiqiy tahrir qilgan xodim.
    // Tartiblash (boardOrder) hech qachon egalikni o'zgartirmaydi. Hamma lidni ko'radigan rahbar tahriri ham lidni
    // o'ziga o'tkazmaydi: u lid taqsimotdan jimgina chiqib ketardi.
    let nextOwnerId: string | undefined
    if (canEditAll) {
      nextOwnerId = input.ownerId
    } else if (input.ownerId === auth.user.id || (existingLead.ownerId == null && !isBoardOrderOnly)) {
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
    // Mas'uli belgilangan lid "Saralanmaganlar"da qolsa, xodim uni ko'rmaydi (yaratish va taqsimot bilan bir xil qoida)
    const nextStatus =
      ownerChanged && (normalizedStatus ?? currentStatus) === "UNASSIGNED" ? "NEW" : normalizedStatus
    const statusChanged = nextStatus !== undefined && nextStatus !== currentStatus

    const updateInput = {
      status: nextStatus,
      title: sanitizedTitle,
      firstName: sanitizedFirstName,
      lastName: sanitizedLastName,
      name: derivedName === null ? sanitizedName || null : derivedName ?? sanitizedName,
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

    // Lidning o'zidan oldin: maydon qiymati rad etilsa, xato ko'rsatilib turib lid yarim saqlanib qolmaydi
    if (input.customFields) {
      await upsertCustomFieldValues({
        workspaceId,
        entityType: CustomFieldEntityType.lead,
        entityId: id,
        values: input.customFields,
        serviceTypeKey: serviceType.key,
      })
    }
    const lead = await leadService.update(id, workspaceId, updateInput, {
      afterLeadId: input.afterLeadId ?? null,
      pipelineId: options.stagePipelineId,
    })
    if (ownerChanged && input.ownerId) {
      await assignLeadLinksToOwner({
        workspaceId,
        leadId: id,
        contactId: existingLead.contactId,
        userId: input.ownerId,
      })
    }

    if (statusChanged || ownerChanged) {
      await bumpDashboardCacheSafe(workspaceId)
    }

    if (statusChanged) {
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
    const scopedStage = await ensureStageScope(auth, workspaceId, stageId, "deals")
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
    // Statusni robot qaytargan yoki forma lidni bitimi bilan yaratgan bo'lishi mumkin — ikkinchi bitim ochilmaydi
    if (await repository.leadHasLiveDeal(workspaceId, id)) {
      throw new Error(LEAD_HAS_DEAL_ERROR)
    }

    const requestedOwnerId = ownerId?.trim() || null
    if (requestedOwnerId && requestedOwnerId !== auth.user.id) {
      // Rol NOMI ("Sotuvchi") emas — deals:edit/view ruxsati bo'yicha
      await assertMemberCanOwnEntity(workspaceId, requestedOwnerId, "deals")
    }

    let finalOwnerId = requestedOwnerId ?? auth.user.id
    // Lid operatorining bitimlarga ruxsati bo'lmasa, bitim unga berilmaydi: u bitimni ocha ham olmasdi
    if (
      !requestedOwnerId &&
      lead.ownerId &&
      lead.ownerId !== auth.user.id &&
      (await canMemberOwnEntity(workspaceId, lead.ownerId, "deals"))
    ) {
      finalOwnerId = lead.ownerId
    }
    // Sotuvchi tanlanmagan bo'lsa lid operatorida qoladi: "mijozing keldi" robotlari uni shu yerdan topadi
    const leadOwnerId = requestedOwnerId ?? lead.ownerId ?? finalOwnerId
    const fallbackOrgUnitId = await resolveWorkspaceMemberOrgUnitId(workspaceId, finalOwnerId)
    const targetOrgUnitId = scopedStage.value.pipeline.orgUnitId ?? lead.orgUnitId ?? fallbackOrgUnitId
    const dealStatus = getEffectiveDealStatus(stage.stageType, stage.name)
    const phoneCountry = await getWorkspacePhoneCountry(workspaceId)
    const currency = await getWorkspaceDefaultCurrency(workspaceId)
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

      const createdDeal = await repository.createDealFromLeadConversion(
        {
          workspaceId,
          pipelineId: scopedStage.value.pipelineId,
          stageId: stage.id,
          orgUnitId: targetOrgUnitId,
          contactId,
          leadId: lead.id,
          ownerId: finalOwnerId,
          title: lead.title || `Bitim: ${lead.name || "Nomsiz lid"}`,
          currency,
          leadSourceId: lead.leadSourceId,
          serviceTypeId: lead.serviceTypeId,
          universityId: lead.universityId,
          facultyId: lead.facultyId,
          programId: lead.programId,
          utmSource: lead.utmSource,
          utmMedium: lead.utmMedium,
          utmCampaign: lead.utmCampaign,
          status: dealStatus,
          boardOrder: BOARD_TOP_ORDER,
          closedAt: isClosingStatus(dealStatus) ? now : null,
        },
        tx
      )

      await repository.relinkLeadTasksToDeal(workspaceId, lead.id, createdDeal.id, contactId, tx)
      await repository.relinkLeadNotesToDeal(workspaceId, lead.id, createdDeal.id, contactId, tx)
      await repository.relinkLeadConversationsToDeal(workspaceId, lead.id, createdDeal.id, contactId, tx)
      await repository.markLeadConverted(workspaceId, lead.id, contactId, leadOwnerId, targetOrgUnitId, tx)

      return createdDeal
    })

    // invalidateDealCaches → invalidateDealCache dashboard kesh versiyasini ham oshiradi
    await invalidateDealCaches(workspaceId, [deal.id], [deal.pipelineId])
    if (!lead.contactId) await invalidateEntityCache("contacts", workspaceId)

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
      ownerId: leadOwnerId,
      previousStatus: lead.status,
      previousOwnerId: lead.ownerId,
    })

    return deal
  }

  /**
   * Ustun ichidagi joy: faqat boardOrder (egasi/orgUnit hech qachon o'zgarmaydi). Huquq faqat ko'chirilayotgan
   * lidga tekshiriladi — boshqalarning kartalari o'zaro tartibini saqlaydi.
   */
  async moveLeadWithinColumn(auth: AuthenticatedContext, leadId: string, position: LeadBoardPosition) {
    const workspaceId = auth.workspace.id
    const lead = await repository.findLeadStatusRecord(leadId, workspaceId)
    if (!lead) {
      throw new Error("Lead not found")
    }
    if (!(await canAccessLead(auth, lead, "leads:edit_all"))) {
      throw new Error(LEAD_REORDER_FORBIDDEN_ERROR)
    }

    await leadService.moveWithinColumn(leadId, workspaceId, lead.status, position)
  }

  async getTimeline(workspaceId: string, leadId: string, limit = 100) {
    return repository.findLeadTimeline(workspaceId, leadId, limit)
  }
}

export const leadManagementService = new LeadManagementService()
export { IdentityConflictError }
