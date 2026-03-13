import { NextRequest } from "next/server"
import { z } from "zod"
import { CustomFieldEntityType, Provider } from "@/lib/shared/prisma-enums"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { findContactByIdentifiers, IdentityConflictError, upsertIdentitiesForContact } from "@/lib/server/contacts"
import { leadService } from "@/lib/server/services/lead.service"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { customFieldValueSchema, leadSearchSchema } from "@/lib/validations/schemas"
import { prisma } from "@/lib/server/db"
import { logger } from "@/lib/server/logger"
import {
  assertRequiredCustomFields,
  getCustomFieldValidationMessage,
  upsertCustomFieldValues,
} from "@/lib/server/custom-fields"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { badRequest, conflict, forbidden, jsonSuccess, handleApiError } from "@/lib/server/responses"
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
  username: z.string().trim().max(255).optional().nullable(),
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
      username,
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
    const sanitizedUsername = username?.trim() || null
    const sanitizedPhone = phone ? sanitizePhoneNumber(phone) : null
    const sanitizedEmail = email ? sanitizeEmail(email) : null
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
    let scopedLeadSourceSlug: string | null = null
    if (leadSourceId) {
      const leadSource = await prisma.leadSource.findFirst({
        where: {
          id: leadSourceId,
          workspaceId: auth.workspace.id,
        },
        select: { id: true, slug: true },
      })
      if (!leadSource) {
        return badRequest("Lead source not found")
      }
      scopedLeadSourceId = leadSource.id
      scopedLeadSourceSlug = leadSource.slug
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

    const identityProvider = resolveProviderFromLeadSourceSlug(scopedLeadSourceSlug)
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

    const lead = await prisma.$transaction(async (tx: TransactionClient) => {
      let contactId: string | null = null

      if (sanitizedPhone || sanitizedEmail || identities.length > 0) {
        const matchedContact = await findContactByIdentifiers({
          workspaceId: auth.workspace.id,
          phone: sanitizedPhone,
          email: sanitizedEmail,
          identities,
          db: tx,
        })

        if (matchedContact) {
          contactId = matchedContact.id

          await tx.contact.update({
            where: { id: matchedContact.id, workspaceId: auth.workspace.id },
            data: {
              ...(matchedContact.name ? {} : { name: fullName || title || null }),
              ...(matchedContact.phone ? {} : { phone: sanitizedPhone }),
              ...(matchedContact.email ? {} : { email: sanitizedEmail }),
              ...(matchedContact.leadSourceId ? {} : { leadSourceId: scopedLeadSourceId }),
              ...(matchedContact.serviceTypeId ? {} : { serviceTypeId: serviceType.id }),
              ...(matchedContact.universityId ? {} : { universityId: educationPreference.universityId }),
              ...(matchedContact.facultyId ? {} : { facultyId: educationPreference.facultyId }),
              ...(matchedContact.programId ? {} : { programId: educationPreference.programId }),
            },
          })
        } else {
          const createdContact = await tx.contact.create({
            data: {
              workspaceId: auth.workspace.id,
              ownerId: finalOwnerId,
              name: fullName || title || null,
              phone: sanitizedPhone,
              email: sanitizedEmail,
              leadSourceId: scopedLeadSourceId,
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
          await upsertIdentitiesForContact(auth.workspace.id, contactId, identities, tx)
        }
      }

      const createdLead = await leadService.create({
        workspaceId: auth.workspace.id,
        contactId,
        title: title ? sanitizeText(title) : null,
        firstName: sanitizedFirstName,
        lastName: sanitizedLastName,
        name: fullName || null,
        phone: sanitizedPhone,
        email: sanitizedEmail,
        serviceTypeId: serviceType.id,
        universityId: educationPreference.universityId,
        facultyId: educationPreference.facultyId,
        programId: educationPreference.programId,
        leadSourceId: scopedLeadSourceId,
        ownerId: finalOwnerId,
        status: normalizedStatus,
      }, tx, { skipLogging: true })

      if (customFields.length > 0) {
        await upsertCustomFieldValues({
          workspaceId: auth.workspace.id,
          entityType: CustomFieldEntityType.lead,
          entityId: createdLead.id,
          values: customFields,
          serviceTypeKey: serviceType.key,
          db: tx,
        })
      }

      return createdLead
    })

    logger.info({
      type: "business_event",
      event: "lead_created",
      leadId: lead.id,
      workspaceId: auth.workspace.id,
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
