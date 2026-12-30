import { PrismaClientKnownRequestError } from "@prisma/client/runtime/client"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { canAccessEntity, hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import {
    IdentityConflictError,
    assertNoIdentifierConflicts,
    getWorkspacePhoneCountry,
    normalizeEmail,
    normalizePhone,
    formatName,
    upsertIdentitiesForContact,
    type ContactIdentityInput,
  } from "@/lib/server/contacts"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { sanitizePlainText } from "@/lib/server/sanitize"
import { isWorkspaceModuleEnabled } from "@/lib/server/workspace-settings"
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
import { bumpDashboardCacheVersion } from "@/lib/server/cache"
import { invalidateEntityCache } from "@/lib/server/db/cache"
import { recordTimelineEvent } from "@/lib/server/events"
import { AppError, UnauthorizedError, ForbiddenError, ValidationError, ConflictError, handleError } from "@/lib/server/errors"
import { isValidPhoneInput } from "@/lib/shared/phone"
import { CustomFieldEntityType, Provider, TimelineEntityType } from "@/lib/shared/prisma-enums"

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
  phone: z.string().trim().min(1).nullable().optional(),
  email: z.string().email().nullable().optional(),
  ownerId: z.string().nullable().optional(),
  serviceTypeId: z.string().trim().min(1).nullable().optional(),
  universityId: z.string().trim().min(1).nullable().optional(),
  facultyId: z.string().trim().min(1).nullable().optional(),
  programId: z.string().trim().min(1).nullable().optional(),
  archived: z.boolean().optional(),
  leadSource: z.string().trim().min(1).optional(),
  leadSourceId: z.string().trim().min(1).nullable().optional(),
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

const contactNotFound = () => new AppError("Kontakt topilmadi", "NOT_FOUND", 404)

/** Saqlashdan oldin/keyin solishtirish uchun: forma o'zgarmagan custom fieldlarni ham qayta yuboradi */
async function customFieldSnapshot(workspaceId: string, contactId: string): Promise<string> {
  const rows = await prisma.customFieldValue.findMany({
    where: { workspaceId, entityType: CustomFieldEntityType.contact, entityId: contactId },
    select: { fieldId: true, valueString: true, valueNumber: true, valueBool: true, valueDate: true, valueJson: true },
    orderBy: { fieldId: "asc" },
  })
  return JSON.stringify(rows)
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
    if (!contact) throw contactNotFound()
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
    if (!contact) throw contactNotFound()

    if (!(await canAccessEntity(auth, contact, "contacts:edit_all"))) {
      throw new ForbiddenError("No edit access")
    }
    const canEditAllContacts = await hasPermissionForAuth(auth, "contacts:edit_all")

    const body = await req.json().catch(() => ({}))
    const parsed = updateSchema.safeParse(body)
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues,
        parsed.error.flatten().fieldErrors.email
          ? "Email manzil noto'g'ri. Masalan: ali@example.com"
          : "Kiritilgan ma'lumotlar noto'g'ri"
      )
    }
    // O'zgarmagan mas'ul qayta tekshirilmaydi: workspace'dan chiqarilgan xodimning kontakti ham tahrirlanadi
    const nextOwnerId = parsed.data.ownerId === contact.ownerId ? undefined : parsed.data.ownerId
    // null ham rad etiladi: mas'ulsiz qolgan kontaktni bu xodimning o'zi ham ko'ra olmay qoladi
    if (!canEditAllContacts && nextOwnerId !== undefined && nextOwnerId !== auth.user.id) {
      throw new ForbiddenError(
        nextOwnerId
          ? "Siz kontaktni boshqa xodimga biriktira olmaysiz"
          : "Siz kontaktdan mas'ulni olib tashlay olmaysiz"
      )
    }

    const phoneCountry = await getWorkspacePhoneCountry(workspaceId)
    // undefined — o'zgarmaydi, null — tozalanadi
    const normalizedEmail = parsed.data.email === undefined ? undefined : normalizeEmail(parsed.data.email)
    // O'zgarmagan telefon tekshirilmaydi: eski noto'g'ri raqam qolgan maydonlarni tahrirlashga xalaqit bermasin
    const nextPhone = parsed.data.phone === contact.phone ? undefined : parsed.data.phone
    const normalizedPhone = nextPhone === undefined ? undefined : normalizePhone(nextPhone, phoneCountry)
    if (nextPhone && !(normalizedPhone && isValidPhoneInput(nextPhone, { defaultCountry: phoneCountry }))) {
      throw new ValidationError([], "Noto'g'ri telefon formati")
    }
    // Xom matn saqlanadi (HTML-encode emas); bo'sh natija nomni o'chirmaydi
    const formattedName = body.name ? sanitizePlainText(formatName(body.name) ?? "", 255) || undefined : undefined
    const identityUpdates: ContactIdentityInput[] | undefined = body.identities
      ? body.identities.map((ident: z.infer<typeof identitySchema>) => ({
          provider: ident.provider,
          externalId: ident.externalId,
          username: ident.username,
          phone: normalizePhone(ident.phone ?? null, phoneCountry),
        }))
      : undefined
    // Turkiya randevu maydonlari faqat tr_residence moduli yoqilgan workspace'larda qabul qilinadi
    const randevuEnabled = await isWorkspaceModuleEnabled(workspaceId, "tr_residence")

    let leadSourceIdValue: string | null | undefined
    if (body.leadSourceId && body.leadSourceId === contact.leadSourceId) {
      // Manba o'chirilgan bo'lsa ham kontaktning qolgan maydonlari tahrirlanadi
      leadSourceIdValue = contact.leadSourceId
    } else if (body.leadSourceId) {
      const source = await getLeadSourceByIdOrSlug(workspaceId, body.leadSourceId)
      if (!source) throw new AppError("Lid manbasi topilmadi", "NOT_FOUND", 404)
      leadSourceIdValue = source.id
    } else if (body.leadSource) {
      const source = await ensureLeadSource(workspaceId, slugifyLeadSource(body.leadSource), body.leadSource)
      leadSourceIdValue = source.id
    }

    if (nextOwnerId) {
      const ownerMembership = await prisma.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId,
            userId: nextOwnerId,
          },
        },
        select: { userId: true },
      })
      if (!ownerMembership) {
        throw new ValidationError([], "Tanlangan mas'ul endi xodimlar ro'yxatida yo'q")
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
          current: contact,
        })
      : {
          universityId: contact.universityId ?? null,
          facultyId: contact.facultyId ?? null,
          programId: contact.programId ?? null,
        }

    // Composite workspace relations uchun scalar FK update ishlatamiz.
    type ContactUpdateWithRandevu = {
      name?: string | null
      phone?: string | null
      email?: string | null
      ownerId?: string | null
      serviceTypeId?: string | null
      universityId?: string | null
      facultyId?: string | null
      programId?: string | null
      archivedAt?: Date | null
      leadSourceId?: string | null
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
    if (nextOwnerId !== undefined) data.ownerId = nextOwnerId || null
    if (body.serviceTypeId !== undefined) {
      data.serviceTypeId = serviceType.id
    }
    if (hasEducationInput) {
      data.universityId = educationPreference.universityId ?? null
      data.facultyId = educationPreference.facultyId ?? null
      data.programId = educationPreference.programId ?? null
    }
    if (body.archived === true) data.archivedAt = new Date()
    if (body.archived === false) data.archivedAt = null
    if (body.leadSource !== undefined || body.leadSourceId !== undefined) {
      data.leadSourceId = leadSourceIdValue ?? null
    }
    
    if (randevuEnabled) {
      if (body.randevuRegistrationNumber !== undefined) data.randevuRegistrationNumber = body.randevuRegistrationNumber
      if (body.randevuDocumentNumber !== undefined) data.randevuDocumentNumber = body.randevuDocumentNumber
      if (body.randevuPhone !== undefined) data.randevuPhone = body.randevuPhone
      if (body.randevuEmail !== undefined) data.randevuEmail = body.randevuEmail
      if (body.randevuStatus !== undefined) data.randevuStatus = body.randevuStatus
      if (body.randevuPermitType !== undefined) data.randevuPermitType = body.randevuPermitType
      if (body.randevuDates !== undefined) data.randevuDates = body.randevuDates
      if (body.randevuPttBarcode !== undefined) data.randevuPttBarcode = body.randevuPttBarcode
      if (body.randevuLastCheck !== undefined) {
        const lastCheck = new Date(body.randevuLastCheck)
        if (!Number.isNaN(lastCheck.getTime())) data.randevuLastCheck = lastCheck
      }
    }

    await assertNoIdentifierConflicts({
      workspaceId,
      contactId: contact.id,
      email: data.email as string | null | undefined,
      phone: data.phone as string | null | undefined,
      identities: identityUpdates,
      defaultCountry: phoneCountry,
    })

    await assertRequiredCustomFields({
      workspaceId,
      entityType: CustomFieldEntityType.contact,
      entityId: contact.id,
      values: parsed.data.customFields ?? [],
      serviceTypeKey: serviceType.key,
    })

    const userId = auth.user.id
    const hasColumnChanges = Object.keys(data).length > 0
    const customFieldsBefore = body.customFields?.length ? await customFieldSnapshot(workspaceId, contact.id) : null
    // Bitta tranzaksiya: custom field xato bo'lsa kontakt yarim saqlanib qolmasin
    await prisma.$transaction(async (tx: TransactionClient) => {
      if (hasColumnChanges) {
        await tx.contact.update({ where: { id: contact.id, workspaceId }, data })
        await createAuditLog(
          {
            action: AuditAction.UPDATE,
            entityType: "contact",
            entityId: contact.id,
            userId,
            workspaceId,
            payload: { old: contact, new: data },
          },
          { db: tx, strict: true }
        )
      }

      if (identityUpdates) {
        await upsertIdentitiesForContact(workspaceId, contact.id, identityUpdates, tx)
      }

      if (body.customFields?.length) {
        await upsertCustomFieldValues({
          workspaceId,
          entityType: CustomFieldEntityType.contact,
          entityId: contact.id,
          values: body.customFields,
          serviceTypeKey: serviceType.key,
          db: tx,
        })
      }
    })

    const before = contact as Record<string, unknown>
    const changedFields = Object.entries(data)
      .filter(([key, value]) => String(before[key] ?? "") !== String(value ?? ""))
      .map(([key]) => key)
    if (customFieldsBefore !== null && customFieldsBefore !== (await customFieldSnapshot(workspaceId, contact.id))) {
      changedFields.push("customFields")
    }
    if (identityUpdates?.length) changedFields.push("identities")
    if (changedFields.length > 0) {
      await recordTimelineEvent({
        workspaceId,
        entityType: TimelineEntityType.contact,
        entityId: contact.id,
        type: "contact.updated",
        payload: { fields: changedFields },
      })
    }

    await invalidateEntityCache("contacts", workspaceId)

    const result = await serializeContact(workspaceId, contact.id)
    return NextResponse.json({ contact: result })
  } catch (error) {
    if (error instanceof IdentityConflictError) {
      const conflictErr = new ConflictError(error.message)
      return conflictErr.toResponse()
    }
    if (error instanceof PrismaClientKnownRequestError && error.code === "P2002") {
      return new ConflictError("Kontakt identifikatori allaqachon mavjud").toResponse()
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
    if (!contact) throw contactNotFound()

    if (!(await canAccessEntity(auth, contact, "contacts:delete_all"))) {
      throw new ForbiddenError("No delete access")
    }

    const workspaceId = auth.workspace.id
    const userId = auth.user.id
    const deletedAt = new Date()

    // Soft delete (savatchaga): Deal/Lead/Task/Note/Conversation kontaktga Restrict FK bilan
    // bog'langan — hard delete 500 va qisman o'chirishga olib kelardi. Admin savatchadan tiklay oladi.
    await prisma.$transaction(async (tx: TransactionClient) => {
      const result = await tx.contact.updateMany({
        where: { id: contact.id, workspaceId, deletedAt: null },
        data: { deletedAt },
      })
      if (result.count !== 1) {
        throw contactNotFound()
      }

      await tx.timelineEvent.create({
        data: {
          workspaceId,
          entityType: TimelineEntityType.contact,
          entityId: contact.id,
          type: "deleted",
          payloadJson: { name: contact.name, deletedAt: deletedAt.toISOString(), soft: true },
        },
      })

      await createAuditLog(
        {
          action: AuditAction.DELETE,
          entityType: "contact",
          entityId: contact.id,
          userId,
          workspaceId,
          payload: { name: contact.name, email: contact.email, soft: true },
        },
        { db: tx, strict: true }
      )
    })

    await invalidateEntityCache("contacts", workspaceId)
    // Kontaktning vazifalari ham sanoqdan chiqadi
    await bumpDashboardCacheVersion(workspaceId)

    return NextResponse.json({ ok: true })
  } catch (error) {
    return handleError(error)
  }
}
