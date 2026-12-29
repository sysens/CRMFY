import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { CustomFieldEntityType } from "@/lib/shared/prisma-enums"

import { withAuth } from "@/lib/server/api-handler"
import {
  getCustomFieldValidationMessage,
} from "@/lib/server/custom-fields"
import {
  getEntityPreferenceErrorMessage,
} from "@/lib/server/entity-preferences"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { customFieldValueSchema } from "@/lib/validations/schemas"
import { conversationEntityService } from "@/lib/server/services/conversation-entity.service"

interface RouteParams {
  id: string
}

const leadStatusSchema = z.enum(['NEW', 'CONTACTED', 'QUALIFIED', 'JUNK'])

const createLeadSchema = z.object({
  contactName: z.string().min(1).optional(),
  firstName: z.string().trim().min(1).optional(),
  lastName: z.string().trim().min(1).optional(),
  username: z.string().trim().min(1).optional(),
  contactAge: z.number().int().min(1).max(120).optional(),
  dealTitle: z.string().min(1).optional(),
  entityType: z.enum(['lead', 'deal']).default('deal'),
  serviceTypeId: z.string().trim().min(1).optional().nullable(),
  leadStatus: leadStatusSchema.optional(),
  pipelineId: z.string().optional(),
  stageId: z.string().optional(),
  valueCents: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0),
  universityId: z.string().trim().min(1).optional().nullable(),
  facultyId: z.string().trim().min(1).optional().nullable(),
  programId: z.string().trim().min(1).optional().nullable(),
  customFields: z.array(customFieldValueSchema).optional().default([]),
})

export const POST = withAuth<RouteParams>(async (req, auth, params) => {
  if (!(await hasResourceActionForAuth(auth, "inbox", "edit"))) {
    return NextResponse.json({ error: "Missing permission: inbox:edit" }, { status: 403 })
  }

  const parsed = createLeadSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const {
    contactName,
    firstName,
    lastName,
    username,
    contactAge,
    dealTitle,
    entityType,
    serviceTypeId,
    leadStatus,
    pipelineId,
    stageId,
    valueCents,
    universityId,
    facultyId,
    programId,
    customFields,
  } = parsed.data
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
    const result = await conversationEntityService.createEntity(auth, params!.id, {
      contactName,
      firstName,
      lastName,
      username,
      contactAge,
      dealTitle,
      entityType,
      serviceTypeId,
      leadStatus,
      pipelineId,
      stageId,
      valueCents,
      universityId,
      facultyId,
      programId,
      customFields,
    })

    if (entityType === "lead" && result.lead) {
      return NextResponse.json({
        contact: { id: result.contact.id, name: result.contact.name },
        lead: { id: result.lead.id, title: result.lead.title },
      })
    }

    if (result.deal) {
      return NextResponse.json({
        contact: { id: result.contact.id, name: result.contact.name },
        deal: { id: result.deal.id, title: result.deal.title },
      })
    }

    return NextResponse.json({ error: "Failed to create entity" }, { status: 500 })
  } catch (error) {
    if (error instanceof Error) {
      const preferenceError = getEntityPreferenceErrorMessage(error)
      if (preferenceError !== "Invalid entity preference input") {
        return NextResponse.json({ error: preferenceError }, { status: 400 })
      }
      if (error.name === "CustomFieldValidationError") {
        return NextResponse.json({ error: getCustomFieldValidationMessage(error) }, { status: 400 })
      }
      const status =
        error.message === "Forbidden"
          ? 403
          : error.message.endsWith("not found") || error.message === "Conversation not found"
            ? 404
            : error.message.startsWith("Missing permission:")
              ? 403
              : 400
      return NextResponse.json({ error: error.message }, { status })
    }
    return NextResponse.json({ error: "Failed to create entity" }, { status: 500 })
  }
})
