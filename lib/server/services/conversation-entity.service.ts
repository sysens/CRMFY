import { CustomFieldEntityType, TimelineEntityType } from "@/lib/shared/prisma-enums"

import type { AuthenticatedContext } from "@/lib/server/api-handler"
import { bumpDashboardCacheVersion } from "@/lib/server/cache"
import { invalidateConversationsCache } from "@/lib/server/cache/workspace-cache"
import { invalidateEntityCache } from "@/lib/server/db/cache"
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
import { emitEvent, emitLeadStatusChanged, recordTimelineEvent } from "@/lib/server/events"
import { ensureLeadSource } from "@/lib/server/lead-sources"
import { canAccessEntity, hasResourceActionForAuth } from "@/lib/server/permissions"
import { ensureStageScope } from "@/lib/server/pipeline-scope"
import { broadcastConversationUpdated, broadcastRealtime } from "@/lib/server/realtime"
import { getWorkspaceDefaultCurrency } from "@/lib/server/services/analytics/workspace-time-zone"
import { assertConversationAccess } from "@/lib/server/services/conversation-access"
import * as repository from "@/lib/server/services/conversation.repository"
import { getStatusFromStageType, isClosingStatus } from "@/lib/server/services/deal/deal.enums"
import { invalidateDealCaches } from "@/lib/server/services/deal/deal.service"
import { getClosedLeadStatuses } from "@/lib/server/services/inbox-lead-bridge"
import { orgStructureService } from "@/lib/server/services/org-structure"
import { isWorkspaceModuleEnabled } from "@/lib/server/workspace-settings"

const ACTIVE_APPLICATION_EXCLUDED_STATUSES = ["REJECTED", "CANCELLED"] as const
const LEAD_STATUSES = ["NEW", "CONTACTED", "JUNK"] as const

export type ConversationEntityType = "lead" | "deal"
export type ConversationLeadStatus = (typeof LEAD_STATUSES)[number]

export interface ConversationCreateEntityInput {
  /** Operator o'zi yozgan ism: mavjud kontakt ham shu nomga o'tadi. */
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
            entityType: string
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
      // Lid yoki hujjat voronkasiga tushgan bitim hech qaysi doskada ko'rinmaydi
      if (stage.pipeline && stage.pipeline.entityType !== "deals") {
        throw new Error("Bitim faqat bitimlar voronkasida ochiladi")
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

    // Chat kontakti savatda bo'lsa, uning telefoni va emaili bo'yicha tirik kontakt izlanadi.
    const phone = conversation.contact?.phone
    const email = conversation.contact?.email
    const preResolvedContact =
      (conversation.contactId ? await repository.findConversationContact(workspaceId, conversation.contactId) : null) ??
      (await findContactByIdentifiers({ workspaceId, phone, email, identities: [identity] }))

    // Kontaktni tahrirlash huquqi bo'lmasa, yozilgan ism faqat yangi lid yoki bitimda qoladi.
    const typedContactName = input.contactName?.trim()
    const newContactName =
      typedContactName &&
      preResolvedContact &&
      typedContactName !== preResolvedContact.name &&
      (await hasResourceActionForAuth(auth, "contacts", "edit")) &&
      (await canAccessEntity(auth, preResolvedContact, "contacts:edit_all"))
        ? typedContactName
        : null

    const dealCurrency = await getWorkspaceDefaultCurrency(workspaceId)
    const closedLeadStatuses = await getClosedLeadStatuses(workspaceId)

    const result = await repository.runConversationTransaction(async (tx: TransactionClient) => {
      let createdApplicationId: string | null = null
      let contact = preResolvedContact
        ? await tx.contact.findUnique({ where: { id: preResolvedContact.id, workspaceId, deletedAt: null } })
        : null

      if (!contact) {
        contact = await tx.contact.create({
          data: {
            workspaceId,
            name: fullName || normalizedUsername || `${providerName} ${conversation.externalChatId}`,
            phone,
            email,
            ownerId: auth.user.id,
            leadSourceId: leadSource.id,
            serviceTypeId: serviceType.id,
            universityId: educationPreference.universityId,
            facultyId: educationPreference.facultyId,
            programId: educationPreference.programId,
          },
        })
      } else if (newContactName || !contact.leadSourceId) {
        contact = await tx.contact.update({
          where: { id: contact.id },
          data: {
            name: newContactName || contact.name || fullName || normalizedUsername || undefined,
            ...(contact.leadSourceId
              ? {}
              : {
                  leadSourceId: leadSource.id,
                  serviceTypeId: contact.serviceTypeId ?? serviceType.id,
                  ...(contact.universityId ? {} : { universityId: educationPreference.universityId }),
                  ...(contact.facultyId ? {} : { facultyId: educationPreference.facultyId }),
                  ...(contact.programId ? {} : { programId: educationPreference.programId }),
                }),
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

      const openLeadWhere = {
        workspaceId,
        deletedAt: null,
        status: { notIn: [...closedLeadStatuses.converted, ...closedLeadStatuses.lost] },
      }

      if (input.entityType === "lead") {
        // Kiruvchi xabardan avtomatik lid ochish bilan bir xil qulf (inbox-lead-bridge).
        const lockKey = `${workspaceId}|inbox-lead|${contact.id}`
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`
        const openLead = await tx.lead.findFirst({
          where: {
            ...openLeadWhere,
            OR: [{ contactId: contact.id }, ...(conversation.leadId ? [{ id: conversation.leadId }] : [])],
          },
          orderBy: [{ createdAt: "desc" }],
          select: { title: true },
        })
        if (openLead) {
          throw new Error(
            `Bu mijozda ochiq lid bor${openLead.title ? `: "${openLead.title}"` : ""}. Yangisini yaratish o'rniga shu lid bilan ishlang`
          )
        }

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
            phone: contact.phone,
            email: contact.email,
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
            const application = await tx.application.create({
              data: {
                workspaceId,
                contactId: contact.id,
                universityId: educationPreference.universityId,
                programId: educationPreference.programId,
                status: "PREPARING",
              },
              select: { id: true },
            })
            createdApplicationId = application.id
          }
        }

        return { contact, lead, deal: null, convertedLead: null, createdApplicationId }
      }

      const linkedLead =
        conversation.leadId
          ? await tx.lead.findFirst({
              where: {
                id: conversation.leadId,
                workspaceId,
                deletedAt: null,
              },
              select: { id: true, status: true, ownerId: true },
            })
          : await tx.lead.findFirst({
              where: { ...openLeadWhere, contactId: contact.id },
              orderBy: [{ createdAt: "desc" }],
              select: { id: true, status: true, ownerId: true },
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
          currency: dealCurrency,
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
            ownerId: linkedLead.ownerId ?? auth.user.id,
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
          payloadJson: { source: conversation.channelAccount.provider, conversationId: id },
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
          const application = await tx.application.create({
            data: {
              workspaceId,
              contactId: contact.id,
              universityId: educationPreference.universityId,
              programId: educationPreference.programId,
              dealId: deal.id,
              status: "PREPARING",
            },
            select: { id: true },
          })
          createdApplicationId = application.id
        }
      }

      return { contact, deal, lead: null, convertedLead: linkedLead, createdApplicationId }
    })

    // Suhbatning kontakti va bitimi o'zgardi, chatlar ro'yxati esa keshdan o'qiladi
    await invalidateConversationsCache(workspaceId)
    await broadcastConversationUpdated(workspaceId, id, {
      contactId: result.contact.id,
      dealId: result.deal?.id ?? conversation.dealId,
    })
    // Kontakt shu yerda yaratilishi yoki nomi o'zgarishi mumkin
    await invalidateEntityCache("contacts", workspaceId)
    if (newContactName) {
      await recordTimelineEvent({
        workspaceId,
        entityType: TimelineEntityType.contact,
        entityId: result.contact.id,
        type: "contact.updated",
        payload: { fields: ["name"] },
      })
    }

    // Avtomatlashtirish, workflow va webhook'lar — "Lidlar"/"Bitimlar" sahifasidan yaratilgandagi kabi
    if (result.lead) {
      await bumpDashboardCacheVersion(workspaceId)
      await emitEvent({
        name: "lead.created",
        workspaceId,
        entityType: TimelineEntityType.lead,
        entityId: result.lead.id,
        payload: {
          leadId: result.lead.id,
          source: "inbox.create_lead",
          status: result.lead.status,
          contactId: result.contact.id,
          conversationId: id,
          actorUserId: auth.user.id,
        },
      })
      await broadcastRealtime(workspaceId, {
        type: "lead.created",
        payload: {
          leadId: result.lead.id,
          source: "inbox.create_lead",
          status: result.lead.status,
          ownerId: result.lead.ownerId,
          sourceTs: Date.now(),
        },
      })
    }

    // invalidateDealCaches ochiq bitimlar doskasiga ham xabar beradi
    if (result.deal) {
      await invalidateDealCaches(workspaceId, [result.deal.id], [result.deal.pipelineId])
      await emitEvent({
        name: "deal.created",
        workspaceId,
        entityType: TimelineEntityType.deal,
        entityId: result.deal.id,
        payload: {
          dealId: result.deal.id,
          pipelineId: result.deal.pipelineId,
          stageId: result.deal.stageId,
          leadSourceId: result.deal.leadSourceId,
          leadId: result.deal.leadId,
          conversationId: id,
          actorUserId: auth.user.id,
        },
      })
    }

    if (result.convertedLead) {
      await emitLeadStatusChanged({
        workspaceId,
        leadId: result.convertedLead.id,
        fromStatus: result.convertedLead.status,
        toStatus: "CONVERTED",
        actorUserId: auth.user.id,
      })
      await broadcastRealtime(workspaceId, {
        type: "lead.updated",
        payload: {
          leadId: result.convertedLead.id,
          status: "CONVERTED",
          ownerId: result.convertedLead.ownerId ?? auth.user.id,
          previousStatus: result.convertedLead.status,
          previousOwnerId: result.convertedLead.ownerId,
          sourceTs: Date.now(),
        },
      })
    }

    return result
  }

  getPreferenceErrorMessage(error: Error | null) {
    return getEntityPreferenceErrorMessage(error)
  }
}

export const conversationEntityService = new ConversationEntityService()
