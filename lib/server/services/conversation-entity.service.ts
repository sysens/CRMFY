import { CustomFieldEntityType } from "@/lib/shared/prisma-enums"

import type { AuthenticatedContext } from "@/lib/server/api-handler"
import { invalidateDealCache } from "@/lib/server/cache"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { findContactByIdentifiers, type ContactIdentityInput } from "@/lib/server/contacts"
import {
  assertRequiredCustomFields,
  type CustomFieldValueInput,
  upsertCustomFieldValues,
} from "@/lib/server/custom-fields"
import {
  getEntityPreferenceErrorMessage,
  resolveEducationPreference,
  resolveServiceTypeContext,
} from "@/lib/server/entity-preferences"
import { ensureLeadSource } from "@/lib/server/lead-sources"
import { ensureStageScope } from "@/lib/server/pipeline-scope"
import { assertConversationAccess } from "@/lib/server/services/conversation-access"
import * as repository from "@/lib/server/services/conversation.repository"
import { getStatusFromStageType, isClosingStatus } from "@/lib/server/services/deal/deal.enums"
import { orgStructureService } from "@/lib/server/services/org-structure"
import { isWorkspaceModuleEnabled } from "@/lib/server/workspace-settings"

const ACTIVE_APPLICATION_EXCLUDED_STATUSES = ["REJECTED", "CANCELLED"] as const
const LEAD_STATUSES = ["NEW", "CONTACTED", "QUALIFIED", "JUNK"] as const

export type ConversationEntityType = "lead" | "deal"
export type ConversationLeadStatus = (typeof LEAD_STATUSES)[number]

export interface ConversationCreateEntityInput {
  contactName?: string
  firstName?: string
  lastName?: string
  username?: string
  contactAge?: number
  dealTitle?: string
  entityType: ConversationEntityType
  serviceTypeId?: string | null
  leadStatus?: ConversationLeadStatus
  pipelineId?: string
  stageId?: string
  valueCents: number
  universityId?: string | null
  facultyId?: string | null
  programId?: string | null
  customFields: CustomFieldValueInput[]
}

async function ensureConversationEditAccess(
  auth: AuthenticatedContext,
  conversation: {
    assignedUserId: string | null
    channelAccount: { userId: string | null; members?: Array<{ userId: string }> } | null
    lead?: { ownerId: string | null } | null
    contact?: { ownerId: string | null } | null
  }
) {
  // Ro'yxat/detail bilan bir xil yagona kirish qoidasi.
  await assertConversationAccess(auth, conversation, "inbox:edit_all")
}

async function resolveWorkspaceMemberOrgUnitId(workspaceId: string, userId: string): Promise<string | null> {
  const membership = await repository.findWorkspaceMemberOrgScope(workspaceId, userId)

  if (membership?.orgUnitId) {
    return membership.orgUnitId
  }

  if (membership) {
    return orgStructureService.resolveMembershipOrgUnitId(
      workspaceId,
      membership.branchId ?? null,
      membership.departmentId ?? null
    )
  }

  return orgStructureService.getWorkspaceRootOrgUnitId(workspaceId)
}

export class ConversationEntityService {
  async createEntity(auth: AuthenticatedContext, id: string, input: ConversationCreateEntityInput) {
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

    await assertRequiredCustomFields({
      workspaceId,
      entityType: input.entityType === "lead" ? CustomFieldEntityType.lead : CustomFieldEntityType.deal,
      values: input.customFields,
      serviceTypeKey: serviceType.key,
    })

    if (educationPreference.universityId && educationPreference.programId) {
      const university = await repository.findUniversityValidationRecord(workspaceId, educationPreference.universityId)
      if (!university) {
        throw new Error("University not found")
      }
      if (!university.isActive) {
        throw new Error("Selected university is inactive")
      }
      const program = await repository.findProgramValidationRecord(university.id, educationPreference.programId)
      if (!program) {
        throw new Error("Program not found or does not belong to the selected university")
      }
      if (!program.isActive) {
        throw new Error("Selected program is inactive")
      }
    }

    const conversation = await repository.findConversationPermissionRecord(workspaceId, id)

    if (!conversation) {
      throw new Error("Conversation not found")
    }
    await ensureConversationEditAccess(auth, conversation)

    // Ariza (Application) faqat "education" moduli yoqilgan workspace'larda avtomatik yaratiladi.
    const educationModuleEnabled = await isWorkspaceModuleEnabled(workspaceId, "education")

    const fallbackConversationOrgUnitId = conversation.orgUnitId ??
      await resolveWorkspaceMemberOrgUnitId(workspaceId, conversation.assignedUserId ?? auth.user.id)

    let stage:
      | {
          id: string
          stageType: string | null
          pipelineId: string
          pipeline: {
            orgUnitId: string | null
          } | null
        }
      | null = null
    if (input.entityType === "deal" && input.pipelineId && input.stageId) {
      const scopedStage = await ensureStageScope(auth, workspaceId, input.stageId)
      if (scopedStage.failure) {
        throw new Error(scopedStage.failure.error)
      }
      if (scopedStage.value.pipelineId !== input.pipelineId) {
        throw new Error("Stage does not belong to pipeline")
      }
      stage = await repository.findStageByIdInPipeline(workspaceId, input.pipelineId, scopedStage.value.id)
      if (!stage) {
        throw new Error("Stage not found")
      }
    }

    const providerName =
      conversation.channelAccount.provider.charAt(0).toUpperCase() +
      conversation.channelAccount.provider.slice(1).toLowerCase()
    const normalizedFirstName = input.firstName?.trim() || ""
    const normalizedLastName = input.lastName?.trim() || ""
    const normalizedUsername = input.username?.trim() || ""
    const fullName =
      [normalizedFirstName, normalizedLastName].filter((value) => value.length > 0).join(" ").trim() ||
      input.contactName?.trim() ||
      ""
    const leadSource = await ensureLeadSource(workspaceId, conversation.channelAccount.provider.toLowerCase(), providerName)
    const identity: ContactIdentityInput = {
      provider: conversation.channelAccount.provider,
      externalId: conversation.externalChatId,
      ...(normalizedUsername ? { username: normalizedUsername } : {}),
    }

    const preResolvedContact = conversation.contactId
      ? await repository.findConversationContact(workspaceId, conversation.contactId)
      : await findContactByIdentifiers({ workspaceId, identities: [identity] })

    const result = await repository.runConversationTransaction(async (tx: TransactionClient) => {
      let contact = preResolvedContact
        ? await tx.contact.findUnique({ where: { id: preResolvedContact.id } })
        : null

      if (!contact) {
        contact = await tx.contact.create({
          data: {
            workspaceId,
            name: fullName || normalizedUsername || `${providerName} ${conversation.externalChatId}`,
            ownerId: auth.user.id,
            leadSourceId: leadSource.id,
            serviceTypeId: serviceType.id,
            universityId: educationPreference.universityId,
            facultyId: educationPreference.facultyId,
            programId: educationPreference.programId,
          },
        })
      } else if (!contact.leadSourceId) {
        await tx.contact.update({
          where: { id: contact.id },
          data: {
            name: contact.name || fullName || normalizedUsername || input.contactName,
            leadSourceId: leadSource.id,
            serviceTypeId: contact.serviceTypeId ?? serviceType.id,
            ...(contact.universityId ? {} : { universityId: educationPreference.universityId }),
            ...(contact.facultyId ? {} : { facultyId: educationPreference.facultyId }),
            ...(contact.programId ? {} : { programId: educationPreference.programId }),
          },
        })
      }

      if (input.contactAge != null && input.contactAge > 0) {
        await tx.note.create({
          data: {
            workspaceId,
            contactId: contact.id,
            authorId: auth.user.id,
            body: `Yosh: ${input.contactAge}`,
          },
        })
      }

      const existingIdentity = await tx.contactIdentity.findUnique({
        where: {
          workspaceId_provider_externalId: {
            workspaceId,
            provider: identity.provider,
            externalId: identity.externalId,
          },
        },
      })

      if (!existingIdentity) {
        await tx.contactIdentity.create({
          data: {
            workspaceId,
            contactId: contact.id,
            provider: identity.provider,
            externalId: identity.externalId,
            ...(normalizedUsername ? { username: normalizedUsername } : {}),
          },
        })
      } else if (existingIdentity.contactId !== contact.id) {
        await tx.contactIdentity.update({
          where: { id: existingIdentity.id },
          data: {
            contactId: contact.id,
            ...(normalizedUsername ? { username: normalizedUsername } : {}),
          },
        })
      } else if (normalizedUsername && existingIdentity.username !== normalizedUsername) {
        await tx.contactIdentity.update({
          where: { id: existingIdentity.id },
          data: { username: normalizedUsername },
        })
      }

      if (input.entityType === "lead") {
        const leadOrgUnitId = fallbackConversationOrgUnitId
        const lead = await tx.lead.create({
          data: {
            workspaceId,
            contactId: contact.id,
            ownerId: auth.user.id,
            orgUnitId: leadOrgUnitId,
            title:
              input.dealTitle || `${providerName}: ${contact.name || fullName || normalizedUsername || conversation.externalChatId}`,
            firstName: normalizedFirstName || null,
            lastName: normalizedLastName || null,
            name: fullName || contact.name,
            serviceTypeId: serviceType.id,
            universityId: educationPreference.universityId,
            facultyId: educationPreference.facultyId,
            programId: educationPreference.programId,
            leadSourceId: leadSource.id,
            utmSource: conversation.channelAccount.provider.toLowerCase(),
            status: input.leadStatus ?? "NEW",
          },
        })

        if (input.customFields.length > 0) {
          await upsertCustomFieldValues({
            db: tx,
            workspaceId,
            entityType: CustomFieldEntityType.lead,
            entityId: lead.id,
            values: input.customFields,
            serviceTypeKey: serviceType.key,
          })
        }

        await tx.conversation.update({
          where: { id },
          data: { contactId: contact.id, leadId: lead.id, orgUnitId: leadOrgUnitId },
        })

        if (
          educationModuleEnabled &&
          educationPreference.universityId &&
          educationPreference.programId
        ) {
          const existingApplication = await tx.application.findFirst({
            where: {
              workspaceId,
              contactId: contact.id,
              universityId: educationPreference.universityId,
              programId: educationPreference.programId,
              status: {
                notIn: [...ACTIVE_APPLICATION_EXCLUDED_STATUSES],
              },
            },
            select: { id: true },
          })

          if (!existingApplication) {
            await tx.application.create({
              data: {
                workspaceId,
                contactId: contact.id,
                universityId: educationPreference.universityId,
                programId: educationPreference.programId,
                status: "PREPARING",
              },
            })
          }
        }

        return { contact, lead, deal: null }
      }

      const linkedLead =
        conversation.leadId
          ? await tx.lead.findFirst({
              where: {
                id: conversation.leadId,
                workspaceId,
                deletedAt: null,
              },
              select: { id: true },
            })
          : await tx.lead.findFirst({
              where: {
                workspaceId,
                contactId: contact.id,
                deletedAt: null,
                status: { notIn: ["CONVERTED", "JUNK"] },
              },
              orderBy: [{ createdAt: "desc" }],
              select: { id: true },
            })

      const initialStatus = getStatusFromStageType(stage?.stageType ?? null)
      const dealOrgUnitId =
        stage?.pipeline?.orgUnitId ??
        fallbackConversationOrgUnitId ??
        await resolveWorkspaceMemberOrgUnitId(workspaceId, auth.user.id)
      const deal = await tx.deal.create({
        data: {
          workspaceId,
          pipelineId: input.pipelineId!,
          stageId: input.stageId!,
          orgUnitId: dealOrgUnitId,
          contactId: contact.id,
          leadId: linkedLead?.id ?? null,
          ownerId: auth.user.id,
          serviceTypeId: serviceType.id,
          universityId: educationPreference.universityId,
          facultyId: educationPreference.facultyId,
          programId: educationPreference.programId,
          title: input.dealTitle!,
          valueCents: input.valueCents,
          leadSource: leadSource.slug,
          leadSourceId: leadSource.id,
          status: initialStatus,
          ...(isClosingStatus(initialStatus) ? { closedAt: new Date() } : {}),
        },
      })

      if (input.customFields.length > 0) {
        await upsertCustomFieldValues({
          db: tx,
          workspaceId,
          entityType: CustomFieldEntityType.deal,
          entityId: deal.id,
          values: input.customFields,
          serviceTypeKey: serviceType.key,
        })
      }

      if (linkedLead?.id) {
        await tx.task.updateMany({
          where: { leadId: linkedLead.id, workspaceId },
          data: { dealId: deal.id, contactId: contact.id },
        })

        await tx.note.updateMany({
          where: { leadId: linkedLead.id, workspaceId },
          data: { dealId: deal.id, contactId: contact.id },
        })

        await tx.lead.update({
          where: { id: linkedLead.id },
          data: {
            status: "CONVERTED",
            statusChangedAt: new Date(),
            contactId: contact.id,
            ownerId: auth.user.id,
            orgUnitId: dealOrgUnitId,
          },
        })
      }

      await tx.conversation.update({
        where: { id },
        data: {
          contactId: contact.id,
          dealId: deal.id,
          leadId: linkedLead?.id ?? null,
          orgUnitId: dealOrgUnitId,
        },
      })

      await tx.timelineEvent.create({
        data: {
          workspaceId,
          entityType: "deal",
          entityId: deal.id,
          type: "deal_created",
          payloadJson: { source: "telegram", conversationId: id },
        },
      })

      if (
        educationModuleEnabled &&
        educationPreference.universityId &&
        educationPreference.programId
      ) {
        const existingApplication = await tx.application.findFirst({
          where: {
            workspaceId,
            contactId: contact.id,
            universityId: educationPreference.universityId,
            programId: educationPreference.programId,
            status: {
              notIn: [...ACTIVE_APPLICATION_EXCLUDED_STATUSES],
            },
          },
          select: { id: true },
        })

        if (!existingApplication) {
          await tx.application.create({
            data: {
              workspaceId,
              contactId: contact.id,
              universityId: educationPreference.universityId,
              programId: educationPreference.programId,
              dealId: deal.id,
              status: "PREPARING",
            },
          })
        }
      }

      return { contact, deal, lead: null }
    })

    if (input.entityType === "deal" && result.deal) {
      await invalidateDealCache(result.deal.id, workspaceId)
    }

    return result
  }

  getPreferenceErrorMessage(error: Error | null) {
    return getEntityPreferenceErrorMessage(error)
  }
}

export const conversationEntityService = new ConversationEntityService()
