import { NextResponse } from "next/server"
import { withAuth } from "@/lib/server/api-handler"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { badRequest, notFound, forbidden, handleApiError, jsonSuccess } from "@/lib/server/responses"
import { canAccessEntity, hasResourceActionForAuth } from "@/lib/server/permissions"
import { leadService } from "@/lib/server/services/lead.service"
import {
  LEAD_CONVERSION_REQUIRED_ERROR,
  LEAD_HAS_DEAL_ERROR,
  LEAD_INVALID_PHONE_ERROR,
  leadManagementService,
} from "@/lib/server/services/lead-management.service"
import { canAccessLead } from "@/lib/server/services/lead-access"
import { isValidLeadStage, normalizeLeadStageId } from "@/lib/server/lead-stages"
import { z } from "zod"
import { CustomFieldEntityType } from "@/lib/shared/prisma-enums"
import { customFieldValueSchema } from "@/lib/validations/schemas"
import {
  getCustomFieldValidationMessage,
} from "@/lib/server/custom-fields"
import { serializeEntityWithCustomFields } from "@/lib/server/serialization"
import {
  getEntityPreferenceErrorMessage,
} from "@/lib/server/entity-preferences"

export const dynamic = "force-dynamic"

interface RouteParams {
  id: string
}

const updateLeadSchema = z.object({
  status: z.string().trim().min(1).max(128).optional(),
  title: z.string().trim().max(255).optional(),
  firstName: z.string().trim().max(255).optional().nullable(),
  lastName: z.string().trim().max(255).optional().nullable(),
  name: z.string().trim().max(255).optional(),
  phone: z.string().trim().max(50).optional(),
  email: z.string().trim().email().max(255).optional().nullable(),
  boardOrder: z.number().int().min(0).optional(),
  afterLeadId: z.string().trim().min(1).optional().nullable(),
  serviceTypeId: z.string().trim().min(1).optional().nullable(),
  universityId: z.string().trim().min(1).optional().nullable(),
  facultyId: z.string().trim().min(1).optional().nullable(),
  programId: z.string().trim().min(1).optional().nullable(),
  pipelineId: z.string().trim().min(1).optional().nullable(),
  ownerId: z.string().trim().min(1).optional(),
  leadSourceId: z.string().trim().min(1).optional().nullable(),
  customFields: z.array(customFieldValueSchema).optional(),
})

export const GET = withAuth<RouteParams>(async (req, auth, params) => {
  if (!(await hasResourceActionForAuth(auth, "leads", "view"))) {
    return forbidden("Missing permission: leads:view")
  }

  const { id } = params!

  const lead = await leadService.findById(id, auth.workspace.id)
  if (!lead) return notFound("Lead not found")

  // Board bilan bir xil qoida: egasiz (UNASSIGNED bo'lmagan) lidlar ham ko'rinadi
  if (!(await canAccessLead(auth, lead, "leads:view_all"))) {
    return forbidden("No access to this lead")
  }

  const serializedLead = await serializeEntityWithCustomFields(
    CustomFieldEntityType.lead,
    auth.workspace.id,
    async () => lead
  )

  return jsonSuccess(serializedLead ?? lead)
})

export const PATCH = withAuth<RouteParams>(async (req, auth, params) => {
  if (!(await hasResourceActionForAuth(auth, "leads", "edit"))) {
    return forbidden("Missing permission: leads:edit")
  }

  const { id } = params!

  try {
    const body = await req.json().catch(() => ({}))
    const parsed = updateLeadSchema.safeParse(body)

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid body", issues: parsed.error.flatten() },
        { status: 400 }
      )
    }

    const existingLead = await leadService.findById(id, auth.workspace.id)
    if (!existingLead) return notFound("Lead not found")

    if (!(await canAccessLead(auth, existingLead, "leads:edit_all"))) {
      return forbidden("No permission to edit this lead")
    }

    const { pipelineId, ...leadUpdateInput } = parsed.data
    const stagePipelineId = pipelineId?.trim() || null
    const normalizedStatus = leadUpdateInput.status !== undefined
      ? normalizeLeadStageId(leadUpdateInput.status) ?? leadUpdateInput.status.trim()
      : undefined

    if (normalizedStatus && !(await isValidLeadStage(auth.workspace.id, normalizedStatus, { pipelineId: stagePipelineId }))) {
      return badRequest("Lead bosqichi topilmadi")
    }

    const lead = await leadManagementService.updateLead(auth, id, {
      ...leadUpdateInput,
      status: normalizedStatus,
    }, {
      stagePipelineId,
    })
    await createAuditLog({
      action: AuditAction.UPDATE,
      entityType: "lead",
      entityId: id,
      payload: parsed.data,
      userId: auth.user.id,
      workspaceId: auth.workspace.id,
      req,
    })

    const serializedLead = await serializeEntityWithCustomFields(
      CustomFieldEntityType.lead,
      auth.workspace.id,
      async () => lead
    )

    return jsonSuccess(serializedLead ?? lead)
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "Siz lidni boshqa xodimga o'tkaza olmaysiz") {
        return NextResponse.json({ error: error.message }, { status: 403 })
      }
      if (
        error.message === "Owner not in workspace" ||
        error.message === "Lead bosqichi topilmadi" ||
        error.message === LEAD_CONVERSION_REQUIRED_ERROR ||
        error.message === LEAD_HAS_DEAL_ERROR ||
        error.message === LEAD_INVALID_PHONE_ERROR ||
        error.name === "OwnerNotEligibleError"
      ) {
        return NextResponse.json({ error: error.message }, { status: 400 })
      }
      if (error.message === "Lead source not found") {
        return NextResponse.json({ error: error.message }, { status: 404 })
      }
      if (error.message === "Lead not found") {
        return NextResponse.json({ error: error.message }, { status: 404 })
      }
      const preferenceError = getEntityPreferenceErrorMessage(error)
      if (preferenceError !== "Invalid entity preference input") {
        return NextResponse.json({ error: preferenceError }, { status: 400 })
      }
    }
    if (error instanceof Error && error.name === "CustomFieldValidationError") {
      return NextResponse.json({ error: getCustomFieldValidationMessage(error) }, { status: 400 })
    }
    return handleApiError(error, "leads/[id]/PATCH")
  }
})

export const DELETE = withAuth<RouteParams>(async (req, auth, params) => {
  if (!(await hasResourceActionForAuth(auth, "leads", "delete"))) {
    return forbidden("Missing permission: leads:delete")
  }

  const { id } = params!

  try {
    const existingLead = await leadService.findById(id, auth.workspace.id)
    if (!existingLead) return notFound("Lead not found")

    if (!(await canAccessEntity(auth, existingLead, "leads:delete_all"))) {
      return forbidden("No permission to delete this lead")
    }

    await leadManagementService.deleteLead(auth.workspace.id, existingLead)
    await createAuditLog({
      action: AuditAction.DELETE,
      entityType: "lead",
      entityId: id,
      payload: { title: existingLead.title, name: existingLead.name },
      userId: auth.user.id,
      workspaceId: auth.workspace.id,
      req,
    })
    return jsonSuccess({ success: true })
  } catch (error) {
    return handleApiError(error, "leads/[id]/DELETE")
  }
})
