import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { CustomFieldEntityType } from "@prisma/client"

import { getAuth } from "@/lib/server/auth"
import { invalidateDealCache } from "@/lib/server/cache"
import { findContactByIdentifiers, type ContactIdentityInput } from "@/lib/server/contacts"
import {
  assertRequiredCustomFields,
  getCustomFieldValidationMessage,
  upsertCustomFieldValues,
} from "@/lib/server/custom-fields"
import { prisma } from "@/lib/server/db"
import { ensureLeadSource } from "@/lib/server/lead-sources"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { getStatusFromStageType, isClosingStatus } from "@/lib/server/services/deal/deal.enums"
import { validateCsrfToken } from "@/lib/server/csrf"
import { customFieldValueSchema } from "@/lib/validations/schemas"
import { GENERAL_SERVICE_TYPE_KEY } from "@/lib/service-types"

type RouteParams = { params: Promise<{ id: string }> }

const leadStatusSchema = z.enum(['NEW', 'CONTACTED', 'QUALIFIED', 'JUNK'])

const createLeadSchema = z.object({
  contactName: z.string().min(1).optional(),
  contactAge: z.number().int().min(1).max(120).optional(),
  dealTitle: z.string().min(1).optional(),
  entityType: z.enum(['lead', 'deal']).default('deal'),
  leadStatus: leadStatusSchema.optional(),
  pipelineId: z.string().optional(),
  stageId: z.string().optional(),
  valueCents: z.number().int().min(0).default(0),
  universityId: z.string().cuid().optional(),
  programId: z.string().cuid().optional(),
  customFields: z.array(customFieldValueSchema).optional().default([]),
})

export async function POST(req: NextRequest, { params }: RouteParams) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "inbox", "edit"))) {
    return NextResponse.json({ error: "Missing permission: inbox:edit" }, { status: 403 })
  }

  const { id } = await params
  const parsed = createLeadSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const {
    contactName,
    contactAge,
    dealTitle,
    entityType,
    leadStatus,
    pipelineId,
    stageId,
    valueCents,
    universityId,
    programId,
    customFields,
  } = parsed.data
  const workspaceId = auth.workspace.id
  if (!(await hasResourceActionForAuth(auth, "contacts", "view"))) {
    return NextResponse.json({ error: "Missing permission: contacts:view" }, { status: 403 })
  }
  if (entityType === "lead" && !(await hasResourceActionForAuth(auth, "leads", "create"))) {
    return NextResponse.json({ error: "Missing permission: leads:create" }, { status: 403 })
  }
  if (entityType === "deal" && !(await hasResourceActionForAuth(auth, "deals", "create"))) {
    return NextResponse.json({ error: "Missing permission: deals:create" }, { status: 403 })
  }

  // Validate required fields based on entity type
  if (entityType === 'deal' && (!dealTitle || !pipelineId || !stageId)) {
    return NextResponse.json({ error: "dealTitle, pipelineId, and stageId are required for deal creation" }, { status: 400 })
  }

  try {
    await assertRequiredCustomFields({
      workspaceId,
      entityType: entityType === "lead" ? CustomFieldEntityType.lead : CustomFieldEntityType.deal,
      values: customFields,
      serviceTypeKey: GENERAL_SERVICE_TYPE_KEY,
    })
  } catch (error) {
    return NextResponse.json({ error: getCustomFieldValidationMessage(error) }, { status: 400 })
  }

  // Validate university and program if provided (both required together)
  if (universityId != null || programId != null) {
    if (!(await hasResourceActionForAuth(auth, "applications", "create"))) {
      return NextResponse.json({ error: "Missing permission: applications:create" }, { status: 403 })
    }
    if (!(await hasResourceActionForAuth(auth, "universities", "view"))) {
      return NextResponse.json({ error: "Missing permission: universities:view" }, { status: 403 })
    }

    if (!universityId || !programId) {
      return NextResponse.json({ error: "universityId and programId must be provided together" }, { status: 400 })
    }
    const university = await prisma.university.findFirst({
      where: { id: universityId, workspaceId },
      select: { id: true, isActive: true },
    })
    if (!university) {
      return NextResponse.json({ error: "University not found" }, { status: 404 })
    }
    if (!university.isActive) {
      return NextResponse.json({ error: "Selected university is inactive" }, { status: 400 })
    }
    const program = await prisma.program.findFirst({
      where: { id: programId, universityId },
      select: { id: true, isActive: true },
    })
    if (!program) {
      return NextResponse.json({ error: "Program not found or does not belong to the selected university" }, { status: 404 })
    }
    if (!program.isActive) {
      return NextResponse.json({ error: "Selected program is inactive" }, { status: 400 })
    }
  }

  const conversation = await prisma.conversation.findFirst({
    where: { id, workspaceId },
    select: {
      id: true,
      externalChatId: true,
      contactId: true,
      dealId: true,
      assignedUserId: true,
      channelAccount: { select: { provider: true, userId: true } },
    },
  })

  if (!conversation) {
    return NextResponse.json({ error: "Conversation not found" }, { status: 404 })
  }
  const canEditAllConversations = await hasPermissionForAuth(auth, "inbox:edit_all")
  if (!canEditAllConversations) {
    const isAssignedToCurrentUser = conversation.assignedUserId === auth.user.id
    const isOwnUnassigned =
      !conversation.assignedUserId && conversation.channelAccount?.userId === auth.user.id
    if (!isAssignedToCurrentUser && !isOwnUnassigned) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }
  }

  // Validate stage only for deal creation
  let stage = null
  if (entityType === 'deal' && pipelineId && stageId) {
    stage = await prisma.stage.findFirst({
      where: { id: stageId, pipelineId, workspaceId },
    })

    if (!stage) {
      return NextResponse.json({ error: "Stage not found" }, { status: 404 })
    }
  }

  const providerName = conversation.channelAccount.provider.charAt(0).toUpperCase() + conversation.channelAccount.provider.slice(1).toLowerCase()
  const leadSource = await ensureLeadSource(workspaceId, conversation.channelAccount.provider.toLowerCase(), providerName)
  const identity: ContactIdentityInput = {
    provider: conversation.channelAccount.provider,
    externalId: conversation.externalChatId,
  }

  const preResolvedContact = conversation.contactId
    ? await prisma.contact.findFirst({
        where: { id: conversation.contactId, workspaceId },
      })
    : await findContactByIdentifiers({ workspaceId, identities: [identity] })

  if (!preResolvedContact && !(await hasResourceActionForAuth(auth, "contacts", "create"))) {
    return NextResponse.json({ error: "Missing permission: contacts:create" }, { status: 403 })
  }

  const result = await prisma.$transaction(async (tx) => {
    let contact = preResolvedContact
      ? await tx.contact.findUnique({ where: { id: preResolvedContact.id } })
      : null

    if (!contact) {
      contact = await tx.contact.create({
        data: {
          workspaceId,
          name: contactName ?? `${providerName} ${conversation.externalChatId}`,
          ownerId: auth.user.id,
          leadSourceId: leadSource.id,
        },
      })
    } else if (!contact.leadSourceId) {
      await tx.contact.update({
        where: { id: contact.id },
        data: {
          name: contact.name || contactName,
          leadSourceId: leadSource.id,
        },
      })
    }

    if (contactAge != null && contactAge > 0) {
      await tx.note.create({
        data: {
          workspaceId,
          contactId: contact.id,
          authorId: auth.user.id,
          body: `Yosh: ${contactAge}`,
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
        },
      })
    } else if (existingIdentity.contactId !== contact.id) {
      await tx.contactIdentity.update({
        where: { id: existingIdentity.id },
        data: { contactId: contact.id },
      })
    }

    // Create lead or deal based on entityType
    if (entityType === 'lead') {
      const lead = await tx.lead.create({
        data: {
          workspaceId,
          contactId: contact.id,
          ownerId: auth.user.id,
          title: dealTitle || `${providerName}: ${contact.name}`,
          name: contact.name,
          leadSourceId: leadSource.id,
          utmSource: conversation.channelAccount.provider.toLowerCase(),
          status: leadStatus ?? 'NEW',
        },
      })

      if (customFields.length > 0) {
        await upsertCustomFieldValues({
          db: tx,
          workspaceId,
          entityType: CustomFieldEntityType.lead,
          entityId: lead.id,
          values: customFields,
          serviceTypeKey: GENERAL_SERVICE_TYPE_KEY,
        })
      }

      await tx.conversation.update({
        where: { id },
        data: { contactId: contact.id },
      })

      if (universityId && programId) {
        await tx.application.create({
          data: {
            workspaceId,
            contactId: contact.id,
            universityId,
            programId,
            status: 'PREPARING',
          },
        })
      }

      return { contact, lead, deal: null }
    } else {
      // Create deal: status va closedAt stage type bo'yicha (dashboardda won/lost ko'rinishi uchun)
      const initialStatus = getStatusFromStageType(stage!.stageType)
      const deal = await tx.deal.create({
        data: {
          workspaceId,
          pipelineId: pipelineId!,
          stageId: stageId!,
          contactId: contact.id,
          ownerId: auth.user.id,
          title: dealTitle!,
          valueCents,
          leadSource: leadSource.slug,
          leadSourceId: leadSource.id,
          status: initialStatus,
          ...(isClosingStatus(initialStatus) ? { closedAt: new Date() } : {}),
        },
      })

      if (customFields.length > 0) {
        await upsertCustomFieldValues({
          db: tx,
          workspaceId,
          entityType: CustomFieldEntityType.deal,
          entityId: deal.id,
          values: customFields,
          serviceTypeKey: GENERAL_SERVICE_TYPE_KEY,
        })
      }

      await tx.conversation.update({
        where: { id },
        data: { contactId: contact.id, dealId: deal.id },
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

      if (universityId && programId) {
        await tx.application.create({
          data: {
            workspaceId,
            contactId: contact.id,
            universityId,
            programId,
            dealId: deal.id,
            status: 'PREPARING',
          },
        })
      }

      return { contact, deal, lead: null }
    }
  })

  if (entityType === 'lead' && result.lead) {
    return NextResponse.json({
      contact: { id: result.contact.id, name: result.contact.name },
      lead: { id: result.lead.id, title: result.lead.title },
    })
  } else if (result.deal) {
    await invalidateDealCache(result.deal.id, workspaceId)
    return NextResponse.json({
      contact: { id: result.contact.id, name: result.contact.name },
      deal: { id: result.deal.id, title: result.deal.title },
    })
  }
  
  return NextResponse.json({ error: "Failed to create entity" }, { status: 500 })
}
