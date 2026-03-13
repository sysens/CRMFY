import { NextResponse } from "next/server"
import { withAuth } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { notFound, forbidden, handleApiError, jsonSuccess } from "@/lib/server/responses"
import { canAccessEntity, hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { leadService } from "@/lib/server/services/lead.service"
import { sanitizeEmail, sanitizePhoneNumber, sanitizeText } from "@/lib/server/sanitize"
import { isValidLeadStage, normalizeLeadStageId } from "@/lib/server/lead-stages"
import { z } from "zod"
import { CustomFieldEntityType } from "@/lib/shared/prisma-enums"
import { customFieldValueSchema } from "@/lib/validations/schemas"
import {
  assertRequiredCustomFields,
  getCustomFieldValidationMessage,
  upsertCustomFieldValues,
} from "@/lib/server/custom-fields"
import { serializeEntityWithCustomFields } from "@/lib/server/serialization"
import {
  getEntityPreferenceErrorMessage,
  resolveEducationPreference,
  resolveServiceTypeContext,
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
  serviceTypeId: z.string().trim().min(1).optional().nullable(),
  universityId: z.string().trim().min(1).optional().nullable(),
  facultyId: z.string().trim().min(1).optional().nullable(),
  programId: z.string().trim().min(1).optional().nullable(),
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

  if (!(await canAccessEntity(auth, lead, "leads:view_all"))) {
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

    if (!(await canAccessEntity(auth, existingLead, "leads:edit_all"))) {
      return forbidden("No permission to edit this lead")
    }

    const canEditAll = await hasPermissionForAuth(auth, "leads:edit_all")
    if (!canEditAll && parsed.data.ownerId && parsed.data.ownerId !== auth.user.id) {
      return forbidden("Siz lidni boshqa xodimga o'tkaza olmaysiz")
    }

    const sanitizedTitle = parsed.data.title !== undefined ? sanitizeText(parsed.data.title) : undefined
    const sanitizedFirstName = parsed.data.firstName !== undefined
      ? (parsed.data.firstName ? sanitizeText(parsed.data.firstName) : null)
      : undefined
    const sanitizedLastName = parsed.data.lastName !== undefined
      ? (parsed.data.lastName ? sanitizeText(parsed.data.lastName) : null)
      : undefined
    const sanitizedName = parsed.data.name !== undefined ? sanitizeText(parsed.data.name) : undefined
    const derivedName =
      parsed.data.firstName !== undefined || parsed.data.lastName !== undefined
        ? ([sanitizedFirstName, sanitizedLastName].filter(Boolean).join(" ").trim() || null)
        : undefined
    const sanitizedPhone = parsed.data.phone !== undefined ? sanitizePhoneNumber(parsed.data.phone) : undefined
    const sanitizedEmail = parsed.data.email !== undefined && parsed.data.email !== null
      ? sanitizeEmail(parsed.data.email)
      : parsed.data.email
    const normalizedStatus = parsed.data.status !== undefined
      ? normalizeLeadStageId(parsed.data.status) ?? parsed.data.status.trim()
      : undefined

    if (normalizedStatus && !(await isValidLeadStage(auth.workspace.id, normalizedStatus))) {
      return forbidden("Lead bosqichi topilmadi")
    }

    if (parsed.data.ownerId) {
      const ownerMembership = await prisma.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId: auth.workspace.id,
            userId: parsed.data.ownerId,
          },
        },
        select: { userId: true },
      })
      if (!ownerMembership) {
        return forbidden("Owner not in workspace")
      }
    }

    if (parsed.data.leadSourceId) {
      const source = await prisma.leadSource.findFirst({
        where: {
          id: parsed.data.leadSourceId,
          workspaceId: auth.workspace.id,
        },
        select: { id: true },
      })
      if (!source) {
        return forbidden("Lead source not found")
      }
    }

    const serviceType = await resolveServiceTypeContext({
      workspaceId: auth.workspace.id,
      serviceTypeId: parsed.data.serviceTypeId,
      fallbackServiceTypeId:
        parsed.data.serviceTypeId === undefined ? existingLead.serviceTypeId : null,
    })
    const hasEducationInput =
      parsed.data.universityId !== undefined ||
      parsed.data.facultyId !== undefined ||
      parsed.data.programId !== undefined
    const educationPreference = hasEducationInput
      ? await resolveEducationPreference({
          workspaceId: auth.workspace.id,
          universityId: parsed.data.universityId,
          facultyId: parsed.data.facultyId,
          programId: parsed.data.programId,
        })
      : {
          universityId: existingLead.universityId ?? null,
          facultyId: existingLead.facultyId ?? null,
          programId: existingLead.programId ?? null,
        }

    if (parsed.data.customFields) {
      await assertRequiredCustomFields({
        workspaceId: auth.workspace.id,
        entityType: CustomFieldEntityType.lead,
        entityId: id,
        values: parsed.data.customFields,
        serviceTypeKey: serviceType.key,
      })
    }

    const autoOwnerId =
      existingLead.ownerId == null
        ? auth.user.id
        : undefined

    const updateInput = canEditAll
      ? {
          ...parsed.data,
          status: normalizedStatus,
          title: sanitizedTitle,
          firstName: sanitizedFirstName,
          lastName: sanitizedLastName,
          name: derivedName ?? sanitizedName,
          phone: sanitizedPhone,
          email: sanitizedEmail,
          ownerId: parsed.data.ownerId ?? autoOwnerId,
          serviceTypeId: parsed.data.serviceTypeId !== undefined ? serviceType.id : undefined,
          universityId: hasEducationInput ? educationPreference.universityId : undefined,
          facultyId: hasEducationInput ? educationPreference.facultyId : undefined,
          programId: hasEducationInput ? educationPreference.programId : undefined,
          customFields: undefined,
        }
      : {
          ...parsed.data,
          status: normalizedStatus,
          title: sanitizedTitle,
          firstName: sanitizedFirstName,
          lastName: sanitizedLastName,
          name: derivedName ?? sanitizedName,
          phone: sanitizedPhone,
          email: sanitizedEmail,
          ownerId: autoOwnerId,
          serviceTypeId: parsed.data.serviceTypeId !== undefined ? serviceType.id : undefined,
          universityId: hasEducationInput ? educationPreference.universityId : undefined,
          facultyId: hasEducationInput ? educationPreference.facultyId : undefined,
          programId: hasEducationInput ? educationPreference.programId : undefined,
          customFields: undefined,
        }

    const lead = await leadService.update(id, auth.workspace.id, updateInput)
    if (parsed.data.customFields) {
      await upsertCustomFieldValues({
        workspaceId: auth.workspace.id,
        entityType: CustomFieldEntityType.lead,
        entityId: id,
        values: parsed.data.customFields,
        serviceTypeKey: serviceType.key,
      })
    }

    const serializedLead = await serializeEntityWithCustomFields(
      CustomFieldEntityType.lead,
      auth.workspace.id,
      async () => lead
    )

    return jsonSuccess(serializedLead ?? lead)
  } catch (error) {
    if (error instanceof Error) {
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

    await leadService.delete(id, auth.workspace.id)
    return jsonSuccess({ success: true })
  } catch (error) {
    return handleApiError(error, "leads/[id]/DELETE")
  }
})
