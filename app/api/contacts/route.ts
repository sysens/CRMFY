import { Prisma, TimelineEntityType, CustomFieldEntityType } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { checkPermission, hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { sanitizeText, sanitizeEmail as sanitizeEmailInput, sanitizePhoneNumber, sanitizeSearchQuery } from "@/lib/server/sanitize"
import {
  IdentityConflictError,
  assertNoIdentifierConflicts,
  findContactByIdentifiers,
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
import { invalidateEntityCache } from "@/lib/server/db/cache"
import {
  getEntityPreferenceErrorMessage,
  resolveEducationPreference,
  resolveServiceTypeContext,
} from "@/lib/server/entity-preferences"
import { ensureLeadSource, getLeadSourceByIdOrSlug, slugifyLeadSource } from "@/lib/server/lead-sources"
import { contactService } from "@/lib/server/services/contact/contact.service"
import { serializeEntityWithCustomFields, serializeEntitiesWithCustomFields } from "@/lib/server/serialization"
import { logger } from "@/lib/server/logger"
import { GENERAL_SERVICE_TYPE_KEY } from "@/lib/service-types"

import { recordTimelineEvent } from "@/lib/server/events"
import { checkRateLimit, getIP } from "@/lib/server/rate-limit"
import { contactCreateSchema, contactSearchSchema } from "@/lib/validations/schemas"

type ContactWithRelations = Prisma.ContactGetPayload<{
  include: {
    owner: { select: { id: true; name: true; email: true } }
    leadSource: { select: { id: true; name: true; slug: true } }
    identities: true
  }
}>

async function serializeContact(workspaceId: string, contactId: string) {
  return serializeEntityWithCustomFields(
    CustomFieldEntityType.contact,
    workspaceId,
    () => prisma.contact.findUnique({
      where: { id: contactId, workspaceId },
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
  )
}

async function serializeContacts(workspaceId: string, contacts: ContactWithRelations[]) {
  return serializeEntitiesWithCustomFields(
    CustomFieldEntityType.contact,
    workspaceId,
    contacts
  )
}

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  if (!auth.membership) {
    return NextResponse.json({ error: "Forbidden: No workspace membership" }, { status: 403 })
  }
  if (!(await hasResourceActionForAuth(auth, "contacts", "view"))) {
    return NextResponse.json({ error: "Missing permission: contacts:view" }, { status: 403 })
  }

  const url = new URL(req.url)
  const validation = contactSearchSchema.safeParse(Object.fromEntries(url.searchParams))
  if (!validation.success) {
    return NextResponse.json({ error: "Invalid search parameters", issues: validation.error.flatten() }, { status: 400 })
  }

  const { q, includeArchived, page, limit, leadSource, leadSourceId, ownerId, cursor } = validation.data

  let resolvedLeadSourceId = leadSourceId
  if (leadSource && !leadSourceId) {
    const source = await getLeadSourceByIdOrSlug(auth.workspace.id, slugifyLeadSource(leadSource))
    resolvedLeadSourceId = source?.id
  }

  const canViewAllContacts = await hasPermissionForAuth(auth, "contacts:view_all")
  if (!canViewAllContacts && ownerId && ownerId !== auth.user.id) {
    return NextResponse.json({ error: "Missing permission: contacts:view_all" }, { status: 403 })
  }

  const effectiveOwnerId = canViewAllContacts ? ownerId : auth.user.id

  // Service already handles N+1 optimization with batch loading of custom fields
  const result = await contactService.findMany({
    workspaceId: auth.workspace.id,
    q: q ? sanitizeSearchQuery(q) : undefined,
    includeArchived,
    page,
    limit,
    cursor,
    ownerId: effectiveOwnerId,
    leadSourceId: resolvedLeadSourceId,
    canViewAll: canViewAllContacts,
    userId: auth.user!.id,
  })

  return NextResponse.json({
    contacts: result.data,
    total: result.pagination.total,
    page: result.pagination.page,
    limit: result.pagination.limit,
    totalPages: result.pagination.totalPages,
    nextCursor: result.pagination.nextCursor,
    hasMore: result.pagination.hasMore,
  })
}

interface ContactRequestBody {
  email?: string | null
  phone?: string | null
  name?: string | null
  serviceTypeId?: string | null
  universityId?: string | null
  facultyId?: string | null
  programId?: string | null
  identities?: Array<{ provider: string; externalId: string; username?: string | null; phone?: string | null }>
  leadSourceId?: string
  leadSource?: string
  ownerId?: string
  utmSource?: string
  utmMedium?: string
  utmCampaign?: string
  utmTerm?: string
  utmContent?: string
}

function normalizeContactInput(body: ContactRequestBody) {
  const email = normalizeEmail(body.email ? sanitizeEmailInput(body.email) : null)
  const phone = normalizePhone(body.phone ? sanitizePhoneNumber(body.phone) : null)
  const name = sanitizeText(formatName(body.name ?? null) ?? '')
  const identities = (body.identities ?? []).map((ident) => ({
    provider: ident.provider,
    externalId: ident.externalId,
    username: ident.username ?? null,
    phone: normalizePhone(ident.phone ?? null),
  })) as ContactIdentityInput[]

  return { email, phone, name, identities }
}

async function resolveLeadSource(workspaceId: string, leadSourceId?: string, leadSource?: string): Promise<string | null> {
  if (leadSourceId) {
    const source = await getLeadSourceByIdOrSlug(workspaceId, leadSourceId)
    if (!source) throw new Error("Lead source not found")
    return source.id
  }
  if (leadSource) {
    const source = await ensureLeadSource(workspaceId, slugifyLeadSource(leadSource), leadSource)
    return source.id
  }
  return null
}

async function validateContactRequest(body: ContactRequestBody, workspaceId: string) {
  const { email, phone, name, identities } = normalizeContactInput(body)
  const leadSourceIdValue = await resolveLeadSource(workspaceId, body.leadSourceId, body.leadSource)
  const dedupedContact = await findContactByIdentifiers({ workspaceId, email, phone, identities })

  await assertNoIdentifierConflicts({
    workspaceId,
    contactId: dedupedContact?.id,
    email,
    phone,
    identities,
  })

  return { email, phone, name, identities, leadSourceIdValue, dedupedContact }
}

/**
 * Creates or updates a contact based on deduplication result
 * Extracted to separate business logic from HTTP handling
 */
async function createOrUpdateContact(
  workspaceId: string,
  userId: string,
  body: {
    email?: string | null
    phone?: string | null
    name?: string | null
    ownerId?: string
    serviceTypeId?: string | null
    universityId?: string | null
    facultyId?: string | null
    programId?: string | null
    utmSource?: string
    utmMedium?: string
    utmCampaign?: string
    utmTerm?: string
    utmContent?: string
  },
  validated: Awaited<ReturnType<typeof validateContactRequest>>
) {
  const { email, phone, name, leadSourceIdValue, dedupedContact } = validated

  const data: Prisma.ContactUpdateInput = {
    name,
    phone,
    email,
    owner: body.ownerId ? { connect: { id: body.ownerId } } : undefined,
    serviceType: body.serviceTypeId ? { connect: { id: body.serviceTypeId } } : undefined,
    university:
      body.universityId === null
        ? { disconnect: true }
        : body.universityId
          ? { connect: { id: body.universityId } }
          : undefined,
    faculty:
      body.facultyId === null
        ? { disconnect: true }
        : body.facultyId
          ? { connect: { id: body.facultyId } }
          : undefined,
    program:
      body.programId === null
        ? { disconnect: true }
        : body.programId
          ? { connect: { id: body.programId } }
          : undefined,
    archivedAt: null,
    leadSource: leadSourceIdValue ? { connect: { id: leadSourceIdValue } } : undefined,
    utmSource: body.utmSource,
    utmMedium: body.utmMedium,
    utmCampaign: body.utmCampaign,
    utmTerm: body.utmTerm,
    utmContent: body.utmContent,
  }

  let contactId: string

  if (dedupedContact) {
    const updated = await prisma.contact.update({
      where: { id: dedupedContact.id },
      data: Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined)),
    })
    contactId = updated.id
    createAuditLog({
        action: AuditAction.UPDATE,
        entityType: "contact",
        entityId: contactId,
        payload: { ...data, deduped: true },
        userId,
        workspaceId,
      }).catch((err) => {
        logger.error({ err, contactId, workspaceId }, "Failed to create audit log for contact update")
      })
  } else {
    const created = await prisma.contact.create({
      data: {
        workspaceId,
        name,
        phone,
        email,
        serviceTypeId: body.serviceTypeId ?? undefined,
        universityId: body.universityId ?? undefined,
        facultyId: body.facultyId ?? undefined,
        programId: body.programId ?? undefined,
        ownerId: body.ownerId,
        leadSourceId: leadSourceIdValue ?? undefined,
      },
    })
    contactId = created.id

    Promise.all([
        createAuditLog({
          action: AuditAction.CREATE,
          entityType: "contact",
          entityId: contactId,
          payload: data,
          userId,
          workspaceId,
        }),
        recordTimelineEvent({
          workspaceId,
          entityType: TimelineEntityType.contact,
          entityId: contactId,
          type: "contact.created",
          payload: { name: body.name, email, phone },
        }),
      ]).catch((err) => {
        logger.error({ err, contactId, workspaceId }, "Failed to create audit log or timeline event for contact creation")
      })
  }

  return { contactId, isDeduped: Boolean(dedupedContact) }
}

/**
 * Handles contact identities and custom fields
 * Extracted to separate concerns and improve error handling
 */
async function handleContactRelations(
  workspaceId: string,
  contactId: string,
  identities: ContactIdentityInput[],
  serviceTypeKey: string,
  customFields?: Array<{ 
    fieldId: string
    value: string | number | boolean | Date | string[] | number[] | Record<string, string | number | boolean | null> | null
  }>
) {
  const identityPromise = identities.length
    ? upsertIdentitiesForContact(workspaceId, contactId, identities).catch((err) => {
      if (err instanceof IdentityConflictError) throw err
    })
    : Promise.resolve()

  const customFieldPromise = customFields?.length
      ? upsertCustomFieldValues({
        workspaceId,
        entityType: CustomFieldEntityType.contact,
        entityId: contactId,
        values: customFields,
        serviceTypeKey,
      })
      : Promise.resolve()

  await identityPromise
  await customFieldPromise
}

export async function POST(req: NextRequest) {
  const ip = getIP(req)
  const rl = await checkRateLimit(`rl:contacts:post:${ip}`, {
    windowMs: 60 * 1000,
    maxRequests: 100,
    keyPrefix: 'ratelimit:contacts'
  })
  if (!rl.allowed) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 })
  }

  const check = await checkPermission(req, "contacts:create")
  if (check.error) return NextResponse.json({ error: check.error }, { status: check.status })
  const { auth } = check

  const parsed = contactCreateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const body = parsed.data
  if (!auth || !auth.workspace || !auth.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const workspaceId = auth.workspace.id
  const canEditAllContacts = await hasPermissionForAuth(auth, "contacts:edit_all")

  if (!canEditAllContacts && body.ownerId && body.ownerId !== auth.user.id) {
    return NextResponse.json({ error: "Siz kontaktni boshqa xodimga biriktira olmaysiz" }, { status: 403 })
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
      return NextResponse.json({ error: "Owner not in workspace" }, { status: 400 })
    }
  }

  try {
    const validated = await validateContactRequest(body, workspaceId)
    const hasServiceTypeInput = body.serviceTypeId !== undefined
    const serviceType = await resolveServiceTypeContext({
      workspaceId,
      serviceTypeId: hasServiceTypeInput ? body.serviceTypeId : undefined,
      fallbackServiceTypeId: hasServiceTypeInput ? null : validated.dedupedContact?.serviceTypeId ?? null,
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
          universityId: validated.dedupedContact?.universityId ?? null,
          facultyId: validated.dedupedContact?.facultyId ?? null,
          programId: validated.dedupedContact?.programId ?? null,
        }

    await assertRequiredCustomFields({
      workspaceId,
      entityType: CustomFieldEntityType.contact,
      entityId: validated.dedupedContact?.id,
      values: body.customFields ?? [],
      serviceTypeKey: serviceType.key,
    })
    const { contactId, isDeduped } = await createOrUpdateContact(
      workspaceId,
      auth.user.id,
      {
        ...body,
        serviceTypeId: serviceType.id,
        universityId: educationPreference.universityId,
        facultyId: educationPreference.facultyId,
        programId: educationPreference.programId,
      },
      validated
    )
    await handleContactRelations(
      workspaceId,
      contactId,
      validated.identities,
      serviceType.key,
      body.customFields
    )
    await invalidateEntityCache("contacts", workspaceId)

    const result = await serializeContact(workspaceId, contactId)
    return NextResponse.json({ contact: result, deduped: isDeduped })
  } catch (err) {
    if (err instanceof IdentityConflictError) {
      return NextResponse.json({ error: err.message }, { status: 409 })
    }
    if (err instanceof Error && err.name === "CustomFieldValidationError") {
      return NextResponse.json({ error: getCustomFieldValidationMessage(err) }, { status: 400 })
    }
    if (err instanceof Error && err.message === "Lead source not found") {
      return NextResponse.json({ error: err.message }, { status: 404 })
    }
    if (err instanceof Error) {
      const preferenceError = getEntityPreferenceErrorMessage(err)
      if (preferenceError !== "Invalid entity preference input") {
        return NextResponse.json({ error: preferenceError }, { status: 400 })
      }
    }
    throw err
  }
}
