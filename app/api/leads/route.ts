import { NextRequest } from "next/server"
import { z } from "zod"
import { CustomFieldEntityType } from "@/lib/shared/prisma-enums"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { IdentityConflictError } from "@/lib/server/contacts"
import {
  LEAD_CONVERSION_REQUIRED_ERROR,
  LEAD_INVALID_PHONE_ERROR,
  LEAD_USERNAME_SOURCE_ERROR,
  leadManagementService,
} from "@/lib/server/services/lead-management.service"
import { leadService } from "@/lib/server/services/lead.service"
import { customFieldValueSchema, leadSearchSchema } from "@/lib/validations/schemas"
import { logger } from "@/lib/server/logger"
import {
  getCustomFieldValidationMessage,
} from "@/lib/server/custom-fields"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { badRequest, conflict, forbidden, jsonSuccess, handleApiError } from "@/lib/server/responses"
import {
  getEntityPreferenceErrorMessage,
} from "@/lib/server/entity-preferences"
import { sanitizeSearchQuery } from "@/lib/server/sanitize"
import { isValidLeadStage, normalizeLeadStageId } from "@/lib/server/lead-stages"
import { serializeEntitiesWithCustomFields, serializeEntityWithCustomFields } from "@/lib/server/serialization"

export const dynamic = "force-dynamic"

const leadCreateSchema = z.object({
  title: z.string().trim().max(255).optional().nullable(),
  firstName: z.string().trim().max(255).optional().nullable(),
  lastName: z.string().trim().max(255).optional().nullable(),
  name: z.string().trim().max(255).optional().nullable(),
  username: z.string().trim().max(255).optional().nullable(),
  phone: z.string().trim().max(50).optional().nullable(),
  email: z.string().trim().email().max(255).optional().nullable(),
  serviceTypeId: z.string().trim().min(1).optional().nullable(),
  universityId: z.string().trim().min(1).optional().nullable(),
  facultyId: z.string().trim().min(1).optional().nullable(),
  programId: z.string().trim().min(1).optional().nullable(),
  pipelineId: z.string().trim().min(1).optional().nullable(),
  leadSourceId: z.string().trim().min(1).optional().nullable(),
  ownerId: z.string().trim().min(1).optional().nullable(),
  // Bo'sh string yoki null kelgan holatlarda zod xato bermasdan undefined'ga
  // o'tkazamiz — keyinchalik server default stage'ni o'rnatadi.
  status: z
    .string()
    .trim()
    .max(128)
    .optional()
    .nullable()
    .transform((value) => (value && value.length > 0 ? value : undefined)),
  customFields: z.array(customFieldValueSchema).optional(),
})
const leadStatusSchema = z.string().trim().min(1).max(128)

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  try {
    if (!(await hasResourceActionForAuth(auth, "leads", "create"))) {
      return forbidden("Missing permission: leads:create")
    }

    const parsedBody = leadCreateSchema.safeParse(await req.json().catch(() => null))
    if (!parsedBody.success) {
      return badRequest("Invalid body", parsedBody.error.flatten())
    }

    const { pipelineId, ...leadCreateInput } = parsedBody.data
    const stagePipelineId = pipelineId?.trim() || null
    const normalizedStatus = typeof leadCreateInput.status === "string"
      ? normalizeLeadStageId(leadCreateInput.status) ?? leadCreateInput.status.trim()
      : undefined
    if (normalizedStatus && !(await isValidLeadStage(auth.workspace.id, normalizedStatus, { pipelineId: stagePipelineId }))) {
      return badRequest("Lead bosqichi topilmadi")
    }
    const lead = await leadManagementService.createLead(auth, {
      ...leadCreateInput,
      status: normalizedStatus,
    }, {
      stagePipelineId,
    })

    logger.info({
      type: "business_event",
      event: "lead_created",
      leadId: lead.id,
      workspaceId: auth.workspace.id,
    })
    await createAuditLog({
      action: AuditAction.CREATE,
      entityType: "lead",
      entityId: lead.id,
      payload: parsedBody.data,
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
  } catch (err) {
    if (err instanceof IdentityConflictError) {
      return conflict(err.message)
    }
    if (err instanceof Error) {
      if (
        err.message === "Owner not in workspace" ||
        err.name === "OwnerNotEligibleError" ||
        err.message === LEAD_CONVERSION_REQUIRED_ERROR ||
        err.message === LEAD_INVALID_PHONE_ERROR ||
        err.message === LEAD_USERNAME_SOURCE_ERROR ||
        err.message === "Lead source not found" ||
        err.message === "Lead bosqichi topilmadi"
      ) {
        return badRequest(err.message)
      }
      if (err.message === "Siz faqat o'zingizga biriktiriladigan lid yarata olasiz") {
        return forbidden(err.message)
      }
      const preferenceError = getEntityPreferenceErrorMessage(err)
      if (preferenceError !== "Invalid entity preference input") {
        return badRequest(preferenceError)
      }
    }
    if (err instanceof Error && err.name === "CustomFieldValidationError") {
      return badRequest(getCustomFieldValidationMessage(err))
    }
    return handleApiError(err, "leads.create")
  }
})

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "leads", "view"))) {
    return forbidden("Missing permission: leads:view")
  }

  const url = new URL(req.url)
  const validation = leadSearchSchema.safeParse(Object.fromEntries(url.searchParams))

  if (!validation.success) {
    return badRequest("Invalid search parameters", validation.error.flatten())
  }

  const { q, page, limit, status, pipelineId, leadSourceId, ownerId } = validation.data
    if (status) {
      const normalizedStatus = normalizeLeadStageId(status) ?? status
      const parsedStatus = leadStatusSchema.safeParse(normalizedStatus)
      if (!parsedStatus.success) {
        return badRequest("Invalid status")
      }
    if (!(await isValidLeadStage(auth.workspace.id, parsedStatus.data, { pipelineId }))) {
      return badRequest("Lead bosqichi topilmadi")
    }
  }
  const canViewAllLeads = await hasPermissionForAuth(auth, "leads:view_all")

  const result = await leadService.findMany({
    workspaceId: auth.workspace.id,
    q: q ? sanitizeSearchQuery(q) : undefined,
    status,
    leadSourceId,
    ownerId: canViewAllLeads ? ownerId : auth.user.id,
    page,
    limit,
  })

  const serializedLeads = await serializeEntitiesWithCustomFields(
    CustomFieldEntityType.lead,
    auth.workspace.id,
    result.data
  )

  return jsonSuccess({
    leads: serializedLeads,
    total: result.pagination.total,
    page: result.pagination.page,
    limit: result.pagination.limit,
    totalPages: result.pagination.totalPages,
    nextCursor: result.pagination.nextCursor,
    hasMore: result.pagination.hasMore,
  })
})
