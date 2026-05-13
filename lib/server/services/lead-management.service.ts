import { CustomFieldEntityType, Provider } from "@/lib/shared/prisma-enums"

import type { AuthenticatedContext } from "@/lib/server/api-handler"
import { findContactByIdentifiers, IdentityConflictError, upsertIdentitiesForContact } from "@/lib/server/contacts"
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
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { ensureStageScope } from "@/lib/server/pipeline-scope"
import { sanitizeEmail, sanitizePhoneNumber, sanitizeText } from "@/lib/server/sanitize"
import { isValidLeadStage, normalizeLeadStageId } from "@/lib/server/lead-stages"
import * as repository from "@/lib/server/services/lead.repository"
import { leadService } from "@/lib/server/services/lead.service"
import { orgStructureService } from "@/lib/server/services/org-structure"
import { isOperatorRoleName, isSellerRoleName } from "@/lib/shared/business-rules"
import { Role } from "@/lib/shared/workspace-role"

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

async function ensureWorkspaceMemberExists(workspaceId: string, userId: string): Promise<void> {
  const membership = await repository.findWorkspaceMember(workspaceId, userId)

  if (!membership) {
    throw new Error("Owner not in workspace")
  }
}

async function ensureLeadOwnerTargetAllowed(workspaceId: string, userId: string): Promise<void> {
  const membership = await repository.findWorkspaceMember(workspaceId, userId)
  if (!membership) {
    throw new Error("Owner not in workspace")
  }

  if (membership.role === Role.admin) {
    return
  }

  const customRoleName = membership.customRole?.name ?? ""
  if (!isOperatorRoleName(customRoleName)) {
    throw new Error("Lead owner must be Operator")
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

export class LeadManagementService {
  async createLead(
    auth: AuthenticatedContext,
    input: LeadManualCreateInput,
    options: LeadStageValidationOptions = {}
  ) {
    const workspaceId = auth.workspace.id
    const customFields = input.customFields ?? []
    const sanitizedFirstName = input.firstName ? sanitizeText(input.firstName) : null
    const sanitizedLastName = input.lastName ? sanitizeText(input.lastName) : null
    const sanitizedLegacyName = input.name ? sanitizeText(input.name) : null
    const sanitizedUsername = input.username?.trim() || null
    const sanitizedPhone = input.phone ? sanitizePhoneNumber(input.phone) : null
    const sanitizedEmail = input.email ? sanitizeEmail(input.email) : null
    const fullName = [sanitizedFirstName, sanitizedLastName].filter(Boolean).join(" ").trim() || sanitizedLegacyName
    const normalizedStatus =
      typeof input.status === "string"
        ? normalizeLeadStageId(input.status) ?? input.status.trim()
        : undefined

    if (normalizedStatus && !(await isValidLeadStage(workspaceId, normalizedStatus, { pipelineId: options.stagePipelineId }))) {
      throw new Error("Lead bosqichi topilmadi")
    }

    const requestedOwnerId = typeof input.ownerId === "string" && input.ownerId.trim() ? input.ownerId : undefined
    const canEditAllLeads = await hasPermissionForAuth(auth, "leads:edit_all")
    if (!canEditAllLeads && requestedOwnerId && requestedOwnerId !== auth.user.id) {
      throw new Error("Siz faqat o'zingizga biriktiriladigan lid yarata olasiz")
    }

    const finalOwnerId = canEditAllLeads ? requestedOwnerId || auth.user.id : auth.user.id
    if (requestedOwnerId) {
      await ensureLeadOwnerTargetAllowed(workspaceId, requestedOwnerId)
    }
    await ensureWorkspaceMemberExists(workspaceId, finalOwnerId)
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

    return repository.runLeadTransaction(async (tx: TransactionClient) => {
      let contactId: string | null = null

      if (sanitizedPhone || sanitizedEmail || identities.length > 0) {
        const matchedContact = await findContactByIdentifiers({
          workspaceId,
          phone: sanitizedPhone,
          email: sanitizedEmail,
          identities,
          db: tx,
        })

        if (matchedContact) {
          contactId = matchedContact.id

          await tx.contact.update({
            where: { id: matchedContact.id, workspaceId },
            data: {
              ...(matchedContact.name ? {} : { name: fullName || input.title || null }),
              ...(matchedContact.phone ? {} : { phone: sanitizedPhone }),
              ...(matchedContact.email ? {} : { email: sanitizedEmail }),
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
              name: fullName || input.title || null,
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

      const createdLead = await leadService.create({
        workspaceId,
        contactId,
        title: input.title ? sanitizeText(input.title) : null,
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
          entityId: createdLead.id,
          values: customFields,
          serviceTypeKey: serviceType.key,
          db: tx,
        })
      }

      return createdLead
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

    const targetOwnerId = input.ownerId ?? existingLead.ownerId ?? auth.user.id
    const orgUnitId = await resolveWorkspaceMemberOrgUnitId(workspaceId, targetOwnerId)

    const canEditAll = await hasPermissionForAuth(auth, "leads:edit_all")
    if (!canEditAll && input.ownerId && input.ownerId !== auth.user.id) {
      throw new Error("Siz lidni boshqa xodimga o'tkaza olmaysiz")
    }

    const sanitizedTitle = input.title !== undefined ? sanitizeText(input.title) : undefined
    const sanitizedFirstName = input.firstName !== undefined ? (input.firstName ? sanitizeText(input.firstName) : null) : undefined
    const sanitizedLastName = input.lastName !== undefined ? (input.lastName ? sanitizeText(input.lastName) : null) : undefined
    const sanitizedName = input.name !== undefined ? sanitizeText(input.name) : undefined
    const derivedName =
      input.firstName !== undefined || input.lastName !== undefined
        ? ([sanitizedFirstName, sanitizedLastName].filter(Boolean).join(" ").trim() || null)
        : undefined
    const sanitizedPhone = input.phone !== undefined ? sanitizePhoneNumber(input.phone) : undefined
    const sanitizedEmail = input.email !== undefined && input.email !== null ? sanitizeEmail(input.email) : input.email
    const normalizedStatus = input.status !== undefined ? normalizeLeadStageId(input.status) ?? input.status.trim() : undefined

    if (normalizedStatus && !(await isValidLeadStage(workspaceId, normalizedStatus, { pipelineId: options.stagePipelineId }))) {
      throw new Error("Lead bosqichi topilmadi")
    }

    if (input.ownerId) {
      await ensureWorkspaceMemberExists(workspaceId, input.ownerId)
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
      : {
          universityId: existingLead.universityId ?? null,
          facultyId: existingLead.facultyId ?? null,
          programId: existingLead.programId ?? null,
        }

    if (input.customFields) {
      await assertRequiredCustomFields({
        workspaceId,
        entityType: CustomFieldEntityType.lead,
        entityId: id,
        values: input.customFields,
        serviceTypeKey: serviceType.key,
      })
    }

    const autoOwnerId = existingLead.ownerId == null ? auth.user.id : undefined
    const updateInput = canEditAll
      ? {
          ...input,
          status: normalizedStatus,
          title: sanitizedTitle,
          firstName: sanitizedFirstName,
          lastName: sanitizedLastName,
          name: derivedName ?? sanitizedName,
          phone: sanitizedPhone,
          email: sanitizedEmail,
          ownerId: input.ownerId ?? autoOwnerId,
          orgUnitId,
          serviceTypeId: input.serviceTypeId !== undefined ? serviceType.id : undefined,
          universityId: hasEducationInput ? educationPreference.universityId : undefined,
          facultyId: hasEducationInput ? educationPreference.facultyId : undefined,
          programId: hasEducationInput ? educationPreference.programId : undefined,
          customFields: undefined,
        }
      : {
          ...input,
          status: normalizedStatus,
          title: sanitizedTitle,
          firstName: sanitizedFirstName,
          lastName: sanitizedLastName,
          name: derivedName ?? sanitizedName,
          phone: sanitizedPhone,
          email: sanitizedEmail,
          ownerId: autoOwnerId,
          orgUnitId,
          serviceTypeId: input.serviceTypeId !== undefined ? serviceType.id : undefined,
          universityId: hasEducationInput ? educationPreference.universityId : undefined,
          facultyId: hasEducationInput ? educationPreference.facultyId : undefined,
          programId: hasEducationInput ? educationPreference.programId : undefined,
          customFields: undefined,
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

    const lead = await repository.findLeadForConversion(id, workspaceId)

    if (!lead) {
      throw new Error("Lead not found")
    }

    const requestedOwnerId = ownerId?.trim() || null
    if (requestedOwnerId) {
      await ensureDealOwnerTargetAllowed(workspaceId, requestedOwnerId)
    }

    const availableOwnerId = requestedOwnerId || lead.ownerId || auth.user.id
    const ownerMembership = await repository.findWorkspaceMember(workspaceId, availableOwnerId)
    const finalOwnerId = ownerMembership ? availableOwnerId : auth.user.id
    const fallbackOrgUnitId = await resolveWorkspaceMemberOrgUnitId(workspaceId, finalOwnerId)
    const targetOrgUnitId = scopedStage.value.pipeline.orgUnitId ?? lead.orgUnitId ?? fallbackOrgUnitId

    return repository.runLeadTransaction(async (tx: TransactionClient) => {
      let contactId = lead.contactId

      if (!contactId && (lead.phone || lead.email)) {
        const existingContact = await repository.findContactByPhoneOrEmail(workspaceId, lead.phone, lead.email, tx)

        if (existingContact) {
          contactId = existingContact.id
        } else {
          const newContact = await repository.createConversionContact(
            {
              workspaceId,
              name: lead.name || lead.title,
              phone: lead.phone,
              email: lead.email,
              leadSourceId: lead.leadSourceId,
              ownerId: finalOwnerId,
            },
            tx
          )
          contactId = newContact.id
        }
      }

      const deal = await repository.createDealFromLeadConversion(
        {
          workspaceId,
          pipelineId: scopedStage.value.pipelineId,
          stageId: scopedStage.value.id,
          orgUnitId: targetOrgUnitId,
          contactId,
          leadId: lead.id,
          ownerId: finalOwnerId,
          title: lead.title || `Deal from ${lead.name || "Lead"}`,
          leadSourceId: lead.leadSourceId,
          utmSource: lead.utmSource,
          utmMedium: lead.utmMedium,
          utmCampaign: lead.utmCampaign,
        },
        tx
      )

      await repository.relinkLeadTasksToDeal(workspaceId, lead.id, deal.id, contactId, tx)
      await repository.relinkLeadNotesToDeal(workspaceId, lead.id, deal.id, contactId, tx)
      await repository.markLeadConverted(workspaceId, lead.id, contactId, finalOwnerId, targetOrgUnitId, tx)

      return deal
    })
  }

  async getTimeline(workspaceId: string, leadId: string, limit = 100) {
    return repository.findLeadTimeline(workspaceId, leadId, limit)
  }
}

export const leadManagementService = new LeadManagementService()
export { IdentityConflictError }
