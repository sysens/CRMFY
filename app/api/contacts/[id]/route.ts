import { CustomFieldEntityType, Prisma, Provider, TimelineEntityType } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { canAccessEntity, hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import {
    IdentityConflictError,
    assertNoIdentifierConflicts,
    normalizeEmail,
    normalizePhone,
    formatName,
    upsertIdentitiesForContact,
    type ContactIdentityInput,
  } from "@/lib/server/contacts"
import {
  assertRequiredCustomFields,
  getCustomFieldValidationMessage,
  upsertCustomFieldValues,
} from "@/lib/server/custom-fields"
import { prisma } from "@/lib/server/db"
import {
  getEntityPreferenceErrorMessage,
  resolveEducationPreference,
  resolveServiceTypeContext,
} from "@/lib/server/entity-preferences"
import { ensureLeadSource, getLeadSourceByIdOrSlug, slugifyLeadSource } from "@/lib/server/lead-sources"
import { validateCsrfToken } from "@/lib/server/csrf"
import { NotFoundError, UnauthorizedError, ForbiddenError, ValidationError, ConflictError, handleError } from "@/lib/server/errors"

const identitySchema = z.object({
  provider: z.nativeEnum(Provider),
  externalId: z.string().min(1),
  username: z.string().optional(),
  phone: z.string().optional(),
})

const jsonValueSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.date(),
  z.array(z.string()),
  z.array(z.number()),
  z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
  z.null(),
])

const customFieldValueSchema = z.object({
  fieldId: z.string().min(1),
  value: jsonValueSchema,
})

const updateSchema = z.object({
  name: z.string().trim().min(1).optional(),
  phone: z.string().trim().min(1).optional(),
  email: z.string().email().optional(),
  ownerId: z.string().nullable().optional(),
  serviceTypeId: z.string().trim().min(1).nullable().optional(),
  universityId: z.string().trim().min(1).nullable().optional(),
  facultyId: z.string().trim().min(1).nullable().optional(),
  programId: z.string().trim().min(1).nullable().optional(),
  archived: z.boolean().optional(),
  leadSource: z.string().trim().min(1).optional(),
  leadSourceId: z.string().trim().min(1).optional(),
  identities: z.array(identitySchema).optional(),
  customFields: z.array(customFieldValueSchema).optional(),
  randevuRegistrationNumber: z.string().optional(),
  randevuDocumentNumber: z.string().optional(),
  randevuPhone: z.string().optional(),
  randevuEmail: z.string().optional(),
  randevuStatus: z.string().optional(),
  randevuPermitType: z.string().optional(),
  randevuDates: z.string().optional(),
  randevuPttBarcode: z.string().optional(),
  randevuLastCheck: z.string().optional(),
})

async function serializeContact(workspaceId: string, contactId: string) {
  const contact = await prisma.contact.findFirst({
    where: { id: contactId, workspaceId, deletedAt: null },
    include: {
      identities: true,
      owner: true,
      leadSource: true,
      serviceType: {
        select: {
          id: true,
          key: true,
          name: true,
        },
      },
      university: {
        select: {
          id: true,
          name: true,
        },
      },
      faculty: {
        select: {
          id: true,
          name: true,
        },
      },
      program: {
        select: {
          id: true,
          name: true,
          degree: true,
        },
      },
    },
  })
  if (!contact) return null

  const customFields = await prisma.customFieldValue.findMany({
    where: {
      workspaceId,
      entityType: CustomFieldEntityType.contact,
      entityId: contactId,
    },
    include: { field: true },
  })

  return { ...contact, customFields }
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await getAuth(req)
    if (!auth || !auth.workspace) throw new UnauthorizedError()
    if (!auth.membership) throw new ForbiddenError()
    if (!(await hasResourceActionForAuth(auth, "contacts", "view"))) {
      throw new ForbiddenError("Missing permission: contacts:view")
    }

    const { id } = await params
    const contact = await serializeContact(auth.workspace.id, id)
    if (!contact) throw new NotFoundError("Contact", id)
    if (!(await canAccessEntity(auth, contact, "contacts:view_all"))) {
      throw new ForbiddenError("No view access")
    }

    return NextResponse.json({ contact })
  } catch (error) {
    return handleError(error)
  }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await getAuth(req)
    if (!auth || !auth.workspace) throw new UnauthorizedError()
    if (!auth.membership) throw new ForbiddenError()
    const csrf = await validateCsrfToken(req)
    if (!csrf.valid) throw new ForbiddenError("Invalid CSRF token")
    if (!(await hasResourceActionForAuth(auth, "contacts", "edit"))) {
      throw new ForbiddenError("Missing permission: contacts:edit")
    }

    const { id } = await params
    const workspaceId = auth.workspace.id
    const contact = await prisma.contact.findFirst({ where: { id, workspaceId, deletedAt: null } })
    if (!contact) throw new NotFoundError("Contact", id)

    if (!(await canAccessEntity(auth, contact, "contacts:edit_all"))) {
      throw new ForbiddenError("No edit access")
    }
    const canEditAllContacts = await hasPermissionForAuth(auth, "contacts:edit_all")

    const body = await req.json().catch(() => ({}))
    const parsed = updateSchema.safeParse(body)
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues, "Invalid body")
    }
    if (!canEditAllContacts && parsed.data.ownerId && parsed.data.ownerId !== auth.user.id) {
      throw new ForbiddenError("Siz kontaktni boshqa xodimga biriktira olmaysiz")
    }

    const normalizedEmail = body.email ? normalizeEmail(body.email) : undefined
    const normalizedPhone = body.phone ? normalizePhone(body.phone) : undefined
    const formattedName = body.name ? formatName(body.name) : undefined
    const identityUpdates: ContactIdentityInput[] | undefined = body.identities
      ? body.identities.map((ident: z.infer<typeof identitySchema>) => ({
          provider: ident.provider,
          externalId: ident.externalId,
          username: ident.username,
          phone: normalizePhone(ident.phone ?? null),
        }))
      : undefined

    let leadSourceIdValue: string | null | undefined
    if (body.leadSourceId) {
      const source = await getLeadSourceByIdOrSlug(workspaceId, body.leadSourceId)
      if (!source) throw new NotFoundError("Lead source", body.leadSourceId)
      leadSourceIdValue = source.id
    } else if (body.leadSource) {
      const source = await ensureLeadSource(workspaceId, slugifyLeadSource(body.leadSource), body.leadSource)
      leadSourceIdValue = source.id
    }

    if (body.ownerId) {
      const ownerMembership = await prisma.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId,
            userId: body.ownerId,
          },
        },
        select: { userId: true },
      })
      if (!ownerMembership) {
        throw new ValidationError([], "Owner not in workspace")
      }
    }

    const serviceType = await resolveServiceTypeContext({
      workspaceId,
      serviceTypeId: body.serviceTypeId,
      fallbackServiceTypeId: body.serviceTypeId === undefined ? contact.serviceTypeId : null,
    })

    const hasEducationInput =
      body.universityId !== undefined || body.facultyId !== undefined || body.programId !== undefined
    const educationPreference = hasEducationInput
      ? await resolveEducationPreference({
          workspaceId,
          universityId: body.universityId,
          facultyId: body.facultyId,
          programId: body.programId,
        })
      : {
          universityId: contact.universityId ?? null,
          facultyId: contact.facultyId ?? null,
          programId: contact.programId ?? null,
        }

    // Randevu maydonlari Prisma sxemasida bor; Prisma generatsiya qilingach ContactUpdateInput ularni o'z ichiga oladi
    type ContactUpdateWithRandevu = Prisma.ContactUpdateInput & {
      randevuRegistrationNumber?: string
      randevuDocumentNumber?: string
      randevuPhone?: string
      randevuEmail?: string
      randevuStatus?: string
      randevuPermitType?: string
      randevuDates?: string
      randevuPttBarcode?: string
      randevuLastCheck?: Date
    }
    const data: ContactUpdateWithRandevu = {}
    if (formattedName !== undefined) data.name = formattedName
    if (normalizedPhone !== undefined) data.phone = normalizedPhone ?? null
    if (normalizedEmail !== undefined) data.email = normalizedEmail ?? null
    if (body.ownerId !== undefined) data.owner = body.ownerId ? { connect: { id: body.ownerId } } : { disconnect: true }
    if (body.serviceTypeId !== undefined) {
      data.serviceType = { connect: { id: serviceType.id } }
    }
    if (hasEducationInput) {
      data.university = educationPreference.universityId
        ? { connect: { id: educationPreference.universityId } }
        : { disconnect: true }
      data.faculty = educationPreference.facultyId
        ? { connect: { id: educationPreference.facultyId } }
        : { disconnect: true }
      data.program = educationPreference.programId
        ? { connect: { id: educationPreference.programId } }
        : { disconnect: true }
    }
    if (body.archived === true) data.archivedAt = new Date()
    if (body.archived === false) data.archivedAt = null
    if (body.leadSource !== undefined || body.leadSourceId !== undefined) {
      data.leadSource = leadSourceIdValue
        ? { connect: { id: leadSourceIdValue } }
        : { disconnect: true }
    }
    
    if (body.randevuRegistrationNumber !== undefined) data.randevuRegistrationNumber = body.randevuRegistrationNumber
    if (body.randevuDocumentNumber !== undefined) data.randevuDocumentNumber = body.randevuDocumentNumber
    if (body.randevuPhone !== undefined) data.randevuPhone = body.randevuPhone
    if (body.randevuEmail !== undefined) data.randevuEmail = body.randevuEmail
    if (body.randevuStatus !== undefined) data.randevuStatus = body.randevuStatus
    if (body.randevuPermitType !== undefined) data.randevuPermitType = body.randevuPermitType
    if (body.randevuDates !== undefined) data.randevuDates = body.randevuDates
    if (body.randevuPttBarcode !== undefined) data.randevuPttBarcode = body.randevuPttBarcode
    if (body.randevuLastCheck !== undefined) data.randevuLastCheck = new Date(body.randevuLastCheck)

    await assertNoIdentifierConflicts({
      workspaceId,
      contactId: contact.id,
      email: data.email as string | null | undefined,
      phone: data.phone as string | null | undefined,
      identities: identityUpdates,
    })

    await assertRequiredCustomFields({
      workspaceId,
      entityType: CustomFieldEntityType.contact,
      entityId: contact.id,
      values: parsed.data.customFields ?? [],
      serviceTypeKey: serviceType.key,
    })

    if (Object.keys(data).length) {
      await prisma.contact.update({ where: { id: contact.id }, data: data as Prisma.ContactUpdateInput })
      await createAuditLog({
        action: AuditAction.UPDATE,
        entityType: "contact",
        entityId: contact.id,
        userId: auth.user.id,
        workspaceId,
        payload: { old: contact, new: data }
      })
    }

    if (identityUpdates) {
      await upsertIdentitiesForContact(workspaceId, contact.id, identityUpdates)
    }

    if (body.customFields?.length) {
      await upsertCustomFieldValues({
        workspaceId,
        entityType: CustomFieldEntityType.contact,
        entityId: contact.id,
        values: body.customFields,
        serviceTypeKey: serviceType.key,
      })
    }

    const result = await serializeContact(workspaceId, contact.id)
    return NextResponse.json({ contact: result })
  } catch (error) {
    if (error instanceof IdentityConflictError) {
      const conflictErr = new ConflictError(error.message)
      return conflictErr.toResponse()
    }
    if (error instanceof Error && error.name === "CustomFieldValidationError") {
      return NextResponse.json({ error: getCustomFieldValidationMessage(error) }, { status: 400 })
    }
    if (error instanceof Error) {
      const preferenceError = getEntityPreferenceErrorMessage(error)
      if (preferenceError !== "Invalid entity preference input") {
        return NextResponse.json({ error: preferenceError }, { status: 400 })
      }
    }
    return handleError(error)
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const auth = await getAuth(req)
    if (!auth || !auth.workspace) throw new UnauthorizedError()
    if (!auth.membership) throw new ForbiddenError()
    const csrf = await validateCsrfToken(req)
    if (!csrf.valid) throw new ForbiddenError("Invalid CSRF token")
    if (!(await hasResourceActionForAuth(auth, "contacts", "delete"))) {
      throw new ForbiddenError("Missing permission: contacts:delete")
    }

    const contact = await prisma.contact.findFirst({
      where: { id: id, workspaceId: auth.workspace.id, deletedAt: null },
    })
    if (!contact) throw new NotFoundError("Contact", id)

    if (!(await canAccessEntity(auth, contact, "contacts:delete_all"))) {
      throw new ForbiddenError("No delete access")
    }

    await createAuditLog({
      action: AuditAction.DELETE,
      entityType: "contact",
      entityId: contact.id,
      userId: auth.user.id,
      workspaceId: auth.workspace.id,
      payload: { name: contact.name, email: contact.email }
    })

    await prisma.timelineEvent.create({
      data: {
        workspaceId: auth.workspace.id,
        entityType: TimelineEntityType.contact,
        entityId: contact.id,
        type: "deleted",
        payloadJson: { name: contact.name }
      }
    })

    await prisma.contact.delete({
      where: { id: contact.id, workspaceId: auth.workspace.id },
    })

    return NextResponse.json({ ok: true })
  } catch (error) {
    return handleError(error)
  }
}
