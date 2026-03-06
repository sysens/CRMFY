import { NextRequest } from "next/server"
import { z } from "zod"
import { CustomFieldEntityType } from "@prisma/client"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { leadService } from "@/lib/server/services/lead.service"
import { customFieldValueSchema, leadSearchSchema } from "@/lib/validations/schemas"
import { prisma } from "@/lib/server/db"
import {
  assertRequiredCustomFields,
  getCustomFieldValidationMessage,
  upsertCustomFieldValues,
} from "@/lib/server/custom-fields"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { badRequest, forbidden, jsonSuccess, handleApiError } from "@/lib/server/responses"
import {
  getEntityPreferenceErrorMessage,
  resolveEducationPreference,
  resolveServiceTypeContext,
} from "@/lib/server/entity-preferences"
import { sanitizeText, sanitizeEmail, sanitizePhoneNumber, sanitizeSearchQuery } from "@/lib/server/sanitize"
import { isValidLeadStage, normalizeLeadStageId } from "@/lib/server/lead-stages"
import { serializeEntitiesWithCustomFields, serializeEntityWithCustomFields } from "@/lib/server/serialization"

export const dynamic = "force-dynamic"

const leadCreateSchema = z.object({
  title: z.string().trim().max(255).optional().nullable(),
  firstName: z.string().trim().max(255).optional().nullable(),
  lastName: z.string().trim().max(255).optional().nullable(),
  name: z.string().trim().max(255).optional().nullable(),
  phone: z.string().trim().max(50).optional().nullable(),
  email: z.string().trim().email().max(255).optional().nullable(),
  serviceTypeId: z.string().trim().min(1).optional().nullable(),
  universityId: z.string().trim().min(1).optional().nullable(),
  facultyId: z.string().trim().min(1).optional().nullable(),
  programId: z.string().trim().min(1).optional().nullable(),
  leadSourceId: z.string().trim().min(1).optional().nullable(),
  ownerId: z.string().trim().min(1).optional().nullable(),
  status: z.string().trim().min(1).max(128).optional(),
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

    const {
      title,
      firstName,
      lastName,
      name,
      phone,
      email,
      serviceTypeId,
      universityId,
      facultyId,
      programId,
      leadSourceId,
      ownerId,
      status,
      customFields = [],
    } = parsedBody.data
    const sanitizedFirstName = firstName ? sanitizeText(firstName) : null
    const sanitizedLastName = lastName ? sanitizeText(lastName) : null
    const sanitizedLegacyName = name ? sanitizeText(name) : null
    const fullName = [sanitizedFirstName, sanitizedLastName].filter(Boolean).join(" ").trim() || sanitizedLegacyName
    const normalizedStatus = typeof status === "string"
      ? normalizeLeadStageId(status) ?? status.trim()
      : undefined
    if (normalizedStatus && !(await isValidLeadStage(auth.workspace.id, normalizedStatus))) {
      return badRequest("Lead bosqichi topilmadi")
    }
    const requestedOwnerId = typeof ownerId === "string" && ownerId.trim() ? ownerId : undefined
    const canEditAllLeads = await hasPermissionForAuth(auth, "leads:edit_all")

    if (!canEditAllLeads && requestedOwnerId && requestedOwnerId !== auth.user.id) {
      return forbidden("Siz faqat o'zingizga biriktiriladigan lid yarata olasiz")
    }

    const finalOwnerId = canEditAllLeads ? requestedOwnerId || auth.user.id : auth.user.id
    const ownerMembership = await prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: auth.workspace.id,
          userId: finalOwnerId,
        },
      },
      select: { userId: true },
    })
    if (!ownerMembership) {
      return badRequest("Owner not in workspace")
    }

    let scopedLeadSourceId: string | undefined
    if (leadSourceId) {
      const leadSource = await prisma.leadSource.findFirst({
        where: {
          id: leadSourceId,
          workspaceId: auth.workspace.id,
        },
        select: { id: true },
      })
      if (!leadSource) {
        return badRequest("Lead source not found")
      }
      scopedLeadSourceId = leadSource.id
    }

    const serviceType = await resolveServiceTypeContext({
      workspaceId: auth.workspace.id,
      serviceTypeId,
    })
    const educationPreference = await resolveEducationPreference({
      workspaceId: auth.workspace.id,
      universityId,
      facultyId,
      programId,
    })

    await assertRequiredCustomFields({
      workspaceId: auth.workspace.id,
      entityType: CustomFieldEntityType.lead,
      values: customFields,
      serviceTypeKey: serviceType.key,
    })

    const lead = await leadService.create({
      workspaceId: auth.workspace.id,
      title: title ? sanitizeText(title) : null,
      firstName: sanitizedFirstName,
      lastName: sanitizedLastName,
      name: fullName || null,
      phone: phone ? sanitizePhoneNumber(phone) : null,
      email: email ? sanitizeEmail(email) : null,
      serviceTypeId: serviceType.id,
      universityId: educationPreference.universityId,
      facultyId: educationPreference.facultyId,
      programId: educationPreference.programId,
      leadSourceId: scopedLeadSourceId,
      ownerId: finalOwnerId,
      status: normalizedStatus,
    })

    if (customFields.length > 0) {
      await upsertCustomFieldValues({
        workspaceId: auth.workspace.id,
        entityType: CustomFieldEntityType.lead,
        entityId: lead.id,
        values: customFields,
        serviceTypeKey: serviceType.key,
      })
    }

    const serializedLead = await serializeEntityWithCustomFields(
      CustomFieldEntityType.lead,
      auth.workspace.id,
      async () => lead
    )

    return jsonSuccess(serializedLead ?? lead)
  } catch (err) {
    if (err instanceof Error) {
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
    return badRequest("Invalid search parameters", validation.error.flatten() as Record<string, unknown>)
  }

  const { q, page, limit, status, leadSourceId, ownerId } = validation.data
    if (status) {
      const normalizedStatus = normalizeLeadStageId(status) ?? status
      const parsedStatus = leadStatusSchema.safeParse(normalizedStatus)
      if (!parsedStatus.success) {
        return badRequest("Invalid status")
      }
    if (!(await isValidLeadStage(auth.workspace.id, parsedStatus.data))) {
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
