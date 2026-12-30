import { PrismaClientKnownRequestError } from "@prisma/client/runtime/client"
import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { canAccessEntity, checkPermission, hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { sanitizePlainText, sanitizeEmail as sanitizeEmailInput, sanitizeSearchQuery } from "@/lib/server/sanitize"
import {
  IdentityConflictError,
  assertNoIdentifierConflicts,
  findContactByIdentifiers,
  getWorkspacePhoneCountry,
  normalizeEmail,
  normalizePhone,
  formatName,
  upsertIdentitiesForContact,
  type ContactIdentityInput,
} from "@/lib/server/contacts"
import type { AuthContext } from "@/lib/server/auth"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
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
import { serializeEntityWithCustomFields } from "@/lib/server/serialization"
import { logger } from "@/lib/server/logger"
import { isWorkspaceModuleEnabled } from "@/lib/server/workspace-settings"
import { isValidPhoneInput } from "@/lib/shared/phone"
import {
  CustomFieldEntityType,
  TimelineEntityType,
} from "@/lib/shared/prisma-enums"

import { recordTimelineEvent } from "@/lib/server/events"
import { checkRateLimit, getIP } from "@/lib/server/rate-limit"
import { contactCreateSchema, contactSearchSchema } from "@/lib/validations/schemas"

type DbClient = TransactionClient | typeof prisma

const RANDEVU_FIELDS = [
  "randevuRegistrationNumber",
  "randevuDocumentNumber",
  "randevuPhone",
  "randevuEmail",
] as const

type RandevuFields = Partial<Record<(typeof RANDEVU_FIELDS)[number], string>>

type ContactDedupedUpdateData = RandevuFields & {
  name?: string
  phone?: string | null
  email?: string | null
  ownerId?: string | null
  serviceTypeId?: string
  universityId?: string | null
  facultyId?: string | null
  programId?: string | null
  archivedAt?: Date | null
  leadSourceId?: string
  utmSource?: string
  utmMedium?: string
  utmCampaign?: string
  utmTerm?: string
  utmContent?: string
}

/** Dedup topgan kontaktni joriy foydalanuvchi tahrirlay olmasa — 409 qaytariladi */
class ContactExistsError extends Error {
  /** existingId — faqat foydalanuvchi o'sha kontaktni ko'ra olsa */
  constructor(readonly existingId: string | undefined, ownerId: string | null) {
    super(
      "Bu telefon, email yoki identifikator bilan kontakt allaqachon mavjud" +
        (existingId
          ? ""
          : ownerId
            ? ". U boshqa xodimga biriktirilgan"
            : ". Unga mas'ul xodim biriktirilmagan, administratorga murojaat qiling")
    )
    this.name = "ContactExistsError"
  }
}

async function canEditExistingContact(auth: AuthContext, contact: { ownerId: string | null }): Promise<boolean> {
  if (!(await hasResourceActionForAuth(auth, "contacts", "edit"))) return false
  return canAccessEntity(auth, contact, "contacts:edit_all")
}

async function serializeContact(workspaceId: string, contactId: string) {
  return serializeEntityWithCustomFields(
    CustomFieldEntityType.contact,
    workspaceId,
    () => prisma.contact.findUnique({
      where: { id: contactId, workspaceId },
      include: {
        identities: true,
        owner: { select: { id: true, name: true, email: true, avatarUrl: true } },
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

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Sessiya muddati tugadi, qayta kiring" }, { status: 401 })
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
    return NextResponse.json({ error: "Qidiruv parametrlari noto'g'ri", issues: validation.error.flatten() }, { status: 400 })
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

interface ContactRequestBody extends RandevuFields {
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
  customFields?: Array<{
    fieldId: string
    value:
      | string
      | number
      | boolean
      | Date
      | string[]
      | number[]
      | Record<string, string | number | boolean | null>
      | null
  }>
  utmSource?: string
  utmMedium?: string
  utmCampaign?: string
  utmTerm?: string
  utmContent?: string
}

function toContactRequestBody(
  payload: Omit<ContactRequestBody, "identities"> & {
    identities?: Array<{
      provider?: unknown
      externalId?: unknown
      username?: unknown
      phone?: unknown
    }>
  }
): ContactRequestBody {
  return {
    ...payload,
    identities: payload.identities?.map((identity) => ({
      provider: typeof identity.provider === "string" ? identity.provider : "",
      externalId: typeof identity.externalId === "string" ? identity.externalId : "",
      username: typeof identity.username === "string" ? identity.username : null,
      phone: typeof identity.phone === "string" ? identity.phone : null,
    })),
  }
}

function normalizeContactInput(body: ContactRequestBody, phoneCountry: string | null) {
  const email = normalizeEmail(body.email ? sanitizeEmailInput(body.email) : null)
  const phone = normalizePhone(body.phone ?? null, phoneCountry)
  // Xom matn (HTML-encode emas); bo'sh ism hech qachon mavjud ismni o'chirmaydi
  const name = sanitizePlainText(formatName(body.name ?? null) ?? '', 255)
  const identities = (body.identities ?? []).map((ident) => ({
    provider: ident.provider,
    externalId: ident.externalId,
    username: ident.username ?? null,
    phone: normalizePhone(ident.phone ?? null, phoneCountry),
  })) as ContactIdentityInput[]

  return { email, phone, name, identities }
}

async function resolveLeadSourceWithDb(
  workspaceId: string,
  db: DbClient,
  leadSourceId?: string,
  leadSource?: string,
): Promise<string | null> {
  if (leadSourceId) {
    const source = await getLeadSourceByIdOrSlug(workspaceId, leadSourceId, db)
    if (!source) throw new Error("Lead source not found")
    return source.id
  }
  if (leadSource) {
    const source = await ensureLeadSource(workspaceId, slugifyLeadSource(leadSource), leadSource, db)
    return source.id
  }
  return null
}

async function validateContactRequest(
  body: ContactRequestBody,
  workspaceId: string,
  phoneCountry: string | null,
  db: DbClient = prisma
) {
  const { email, phone, name, identities } = normalizeContactInput(body, phoneCountry)
  const leadSourceIdValue = await resolveLeadSourceWithDb(workspaceId, db, body.leadSourceId, body.leadSource)
  const dedupedContact = await findContactByIdentifiers({
    workspaceId,
    email,
    phone,
    identities,
    db,
    defaultCountry: phoneCountry,
  })

  await assertNoIdentifierConflicts({
    workspaceId,
    contactId: dedupedContact?.id,
    email,
    phone,
    identities,
    db,
    defaultCountry: phoneCountry,
  })

  return { email, phone, name, identities, leadSourceIdValue, dedupedContact }
}

/**
 * Creates or updates a contact based on deduplication result
 * Extracted to separate business logic from HTTP handling
 */
async function createOrUpdateContact(
  db: DbClient,
  workspaceId: string,
  body: RandevuFields & {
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
  const randevu: RandevuFields = {}
  for (const field of RANDEVU_FIELDS) {
    if (body[field] && !dedupedContact?.[field]) randevu[field] = body[field]
  }

  let contactId: string
  let data: ContactDedupedUpdateData

  if (dedupedContact) {
    // Mavjud kontakt: faqat BO'SH maydonlar to'ldiriladi — hech narsa ustidan yozilmaydi
    // (ilgari nom '' ga, telefon/email null ga almashib ketardi)
    data = {
      ...(!dedupedContact.name && name ? { name } : {}),
      ...(!dedupedContact.phone && phone ? { phone } : {}),
      ...(!dedupedContact.email && email ? { email } : {}),
      ...(!dedupedContact.ownerId && body.ownerId ? { ownerId: body.ownerId } : {}),
      ...(!dedupedContact.serviceTypeId && body.serviceTypeId ? { serviceTypeId: body.serviceTypeId } : {}),
      ...(!dedupedContact.universityId && body.universityId ? { universityId: body.universityId } : {}),
      ...(!dedupedContact.facultyId && body.facultyId ? { facultyId: body.facultyId } : {}),
      ...(!dedupedContact.programId && body.programId ? { programId: body.programId } : {}),
      ...(!dedupedContact.leadSourceId && leadSourceIdValue ? { leadSourceId: leadSourceIdValue } : {}),
      ...randevu,
      // Arxivlangan kontakt qayta "yaratilsa" — ro'yxatda ko'rinishi uchun arxivdan chiqariladi
      ...(dedupedContact.archivedAt ? { archivedAt: null } : {}),
    }
    if (Object.keys(data).length > 0) {
      await db.contact.update({
        where: { id: dedupedContact.id, workspaceId },
        data,
      })
    }
    contactId = dedupedContact.id
  } else {
    data = {
      name,
      phone,
      email,
      ownerId: body.ownerId ?? null,
      serviceTypeId: body.serviceTypeId ?? undefined,
      universityId: body.universityId ?? null,
      facultyId: body.facultyId ?? null,
      programId: body.programId ?? null,
      leadSourceId: leadSourceIdValue ?? undefined,
      utmSource: body.utmSource,
      utmMedium: body.utmMedium,
      utmCampaign: body.utmCampaign,
      utmTerm: body.utmTerm,
      utmContent: body.utmContent,
      ...randevu,
    }
    const created = await db.contact.create({
      data: {
        workspaceId,
        name: name || null,
        phone,
        email,
        serviceTypeId: body.serviceTypeId ?? undefined,
        universityId: body.universityId ?? undefined,
        facultyId: body.facultyId ?? undefined,
        programId: body.programId ?? undefined,
        ownerId: body.ownerId,
        leadSourceId: leadSourceIdValue ?? undefined,
        utmSource: body.utmSource,
        utmMedium: body.utmMedium,
        utmCampaign: body.utmCampaign,
        utmTerm: body.utmTerm,
        utmContent: body.utmContent,
        ...randevu,
      },
    })
    contactId = created.id
  }

  return {
    contactId,
    isDeduped: Boolean(dedupedContact),
    auditAction: dedupedContact ? AuditAction.UPDATE : AuditAction.CREATE,
    auditPayload: dedupedContact ? { ...data, deduped: true } : data,
    timelinePayload: dedupedContact
      ? null
      : { name: body.name, email, phone },
  }
}

/** Mavjud kontaktda to'ldirilgan custom fieldlar ustidan yozilmaydi (asosiy maydonlar kabi) */
async function omitFilledCustomFields(
  db: DbClient,
  workspaceId: string,
  contactId: string,
  customFields: ContactRequestBody["customFields"]
): Promise<ContactRequestBody["customFields"]> {
  if (!customFields?.length) return customFields
  const filled = await db.customFieldValue.findMany({
    where: { workspaceId, entityType: CustomFieldEntityType.contact, entityId: contactId },
    select: { fieldId: true },
  })
  const filledIds = new Set(filled.map((row: { fieldId: string }) => row.fieldId))
  return customFields.filter((field) => !filledIds.has(field.fieldId))
}

/**
 * Handles contact identities and custom fields
 * Extracted to separate concerns and improve error handling
 */
async function handleContactRelations(
  db: DbClient,
  workspaceId: string,
  contactId: string,
  identities: ContactIdentityInput[],
  serviceTypeKey: string,
  customFields?: Array<{ 
    fieldId: string
    value: string | number | boolean | Date | string[] | number[] | Record<string, string | number | boolean | null> | null
  }>
) {
  if (identities.length > 0) {
    await upsertIdentitiesForContact(workspaceId, contactId, identities, db)
  }

  if (customFields?.length) {
    await upsertCustomFieldValues({
        workspaceId,
        entityType: CustomFieldEntityType.contact,
        entityId: contactId,
        values: customFields,
        serviceTypeKey,
        db,
      })
  }
}

function isPrismaUniqueConflict(error: unknown): error is PrismaClientKnownRequestError {
  return error instanceof PrismaClientKnownRequestError && error.code === "P2002"
}

export async function POST(req: NextRequest) {
  const ip = getIP(req)
  const rl = await checkRateLimit(`rl:contacts:post:${ip}`, {
    windowMs: 60 * 1000,
    maxRequests: 100,
    keyPrefix: 'ratelimit:contacts'
  })
  if (!rl.allowed) {
    return NextResponse.json({ error: "Juda ko'p urinish. Birozdan keyin qayta urinib ko'ring." }, { status: 429 })
  }

  const check = await checkPermission(req, "contacts:create")
  if (check.error) return NextResponse.json({ error: check.error }, { status: check.status })
  const { auth } = check

  const parsed = contactCreateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    const issues = parsed.error.flatten()
    const error = issues.fieldErrors.email
      ? "Email manzil noto'g'ri. Masalan: ali@example.com"
      : "Kiritilgan ma'lumotlar noto'g'ri"
    return NextResponse.json({ error, issues }, { status: 400 })
  }

  const body = toContactRequestBody(parsed.data)
  if (!auth || !auth.workspace || !auth.user) return NextResponse.json({ error: "Sessiya muddati tugadi, qayta kiring" }, { status: 401 })
  const workspaceId = auth.workspace.id
  const canEditAllContacts = await hasPermissionForAuth(auth, "contacts:edit_all")
  // Egasiz kontakt yaratmaymiz — default: joriy foydalanuvchi
  if (!body.ownerId) {
    body.ownerId = auth.user.id
  }
  const phoneCountry = await getWorkspacePhoneCountry(workspaceId)

  if (body.phone && !isValidPhoneInput(body.phone, { defaultCountry: phoneCountry })) {
    return NextResponse.json({ error: "Noto'g'ri telefon formati" }, { status: 400 })
  }
  const input = normalizeContactInput(body, phoneCountry)
  if (!input.name && !input.phone && !input.email && input.identities.length === 0) {
    return NextResponse.json({ error: "Ism, telefon yoki email kiriting" }, { status: 400 })
  }

  // PATCH kabi: randevu maydonlari faqat tr_residence moduli yoqilgan workspace'larda qabul qilinadi
  if (RANDEVU_FIELDS.some((field) => body[field]) && !(await isWorkspaceModuleEnabled(workspaceId, "tr_residence"))) {
    for (const field of RANDEVU_FIELDS) delete body[field]
  }

  if (!canEditAllContacts && body.ownerId && body.ownerId !== auth.user.id) {
    return NextResponse.json({ error: "Siz kontaktni boshqa xodimga biriktira olmaysiz" }, { status: 403 })
  }
  if (body.ownerId && body.ownerId !== auth.user.id) {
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
      return NextResponse.json({ error: "Tanlangan mas'ul endi xodimlar ro'yxatida yo'q" }, { status: 400 })
    }
  }

  try {
    const writeResult = await prisma.$transaction(async (tx: TransactionClient) => {
      const validated = await validateContactRequest(body, workspaceId, phoneCountry, tx)
      if (validated.dedupedContact && !(await canEditExistingContact(auth, validated.dedupedContact))) {
        const canView = await canAccessEntity(auth, validated.dedupedContact, "contacts:view_all")
        throw new ContactExistsError(
          canView ? validated.dedupedContact.id : undefined,
          validated.dedupedContact.ownerId
        )
      }
      const customFields = validated.dedupedContact
        ? await omitFilledCustomFields(tx, workspaceId, validated.dedupedContact.id, body.customFields)
        : body.customFields
      const hasServiceTypeInput = body.serviceTypeId !== undefined
      const serviceType = await resolveServiceTypeContext({
        workspaceId,
        serviceTypeId: hasServiceTypeInput ? body.serviceTypeId : undefined,
        fallbackServiceTypeId: hasServiceTypeInput ? null : validated.dedupedContact?.serviceTypeId ?? null,
        db: tx,
      })

      const hasEducationInput =
        body.universityId !== undefined || body.facultyId !== undefined || body.programId !== undefined
      const educationPreference = hasEducationInput
        ? await resolveEducationPreference({
            workspaceId,
            universityId: body.universityId,
            facultyId: body.facultyId,
            programId: body.programId,
            db: tx,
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
        values: customFields ?? [],
        serviceTypeKey: serviceType.key,
        db: tx,
      })
      const result = await createOrUpdateContact(
        tx,
        workspaceId,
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
        tx,
        workspaceId,
        result.contactId,
        validated.identities,
        serviceType.key,
        customFields
      )
      return result
    })
    await invalidateEntityCache("contacts", workspaceId)

    createAuditLog({
      action: writeResult.auditAction,
      entityType: "contact",
      entityId: writeResult.contactId,
      payload: writeResult.auditPayload,
      userId: auth.user.id,
      workspaceId,
    }).catch((err: unknown) => {
      logger.error({ err, contactId: writeResult.contactId, workspaceId }, "Failed to create audit log for contact write")
    })

    if (writeResult.timelinePayload) {
      recordTimelineEvent({
        workspaceId,
        entityType: TimelineEntityType.contact,
        entityId: writeResult.contactId,
        type: "contact.created",
        payload: writeResult.timelinePayload,
      }).catch((err: unknown) => {
        logger.error({ err, contactId: writeResult.contactId, workspaceId }, "Failed to create contact timeline event")
      })
    }

    const result = await serializeContact(workspaceId, writeResult.contactId)
    return NextResponse.json({ contact: result, deduped: writeResult.isDeduped })
  } catch (err) {
    if (err instanceof ContactExistsError) {
      return NextResponse.json(
        { error: err.message, code: "CONTACT_EXISTS", existingId: err.existingId },
        { status: 409 }
      )
    }
    if (err instanceof IdentityConflictError) {
      return NextResponse.json({ error: err.message }, { status: 409 })
    }
    if (isPrismaUniqueConflict(err)) {
      return NextResponse.json({ error: "Kontakt identifikatori allaqachon mavjud" }, { status: 409 })
    }
    if (err instanceof Error && err.name === "CustomFieldValidationError") {
      return NextResponse.json({ error: getCustomFieldValidationMessage(err) }, { status: 400 })
    }
    if (err instanceof Error && err.message === "Lead source not found") {
      return NextResponse.json({ error: "Lid manbasi topilmadi" }, { status: 404 })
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
