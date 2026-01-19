import { Prisma, TimelineEntityType, CustomFieldEntityType } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { checkPermission, hasPermission } from "@/lib/server/permissions"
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
import { upsertCustomFieldValues } from "@/lib/server/custom-fields"
import { prisma } from "@/lib/server/db"
import { invalidateEntityCache } from "@/lib/server/db/cache"
import { ensureLeadSource, getLeadSourceByIdOrSlug, slugifyLeadSource } from "@/lib/server/lead-sources"
import { contactService } from "@/lib/server/services/contact.service"

import { recordTimelineEvent } from "@/lib/server/events"
import { checkRateLimit, getIP } from "@/lib/server/rate-limit"
import { contactCreateSchema, contactSearchSchema } from "@/lib/validations/schemas"

async function serializeContact(workspaceId: string, contactId: string) {
  const contact = await prisma.contact.findUnique({
    where: { id: contactId, workspaceId },
    include: {
      identities: true,
      owner: true,
      leadSource: true,
    },
  })
  
  if (!contact) return null

  const customFieldValues = await prisma.customFieldValue.findMany({
    where: { 
      entityType: CustomFieldEntityType.contact,
      entityId: contactId,
      workspaceId,
    },
    include: { field: true },
  })
  
  return { ...contact, customFields: customFieldValues }
}

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!auth.membership) {
    return NextResponse.json({ error: "Forbidden: No workspace membership" }, { status: 403 })
  }

  const url = new URL(req.url)
  const validation = contactSearchSchema.safeParse(Object.fromEntries(url.searchParams))
  if (!validation.success) {
    return NextResponse.json({ error: "Invalid search parameters", issues: validation.error.flatten() }, { status: 400 })
  }

  const { q, includeArchived, page, limit, leadSource, leadSourceId, ownerId, cursor } = validation.data
  const canViewAll = hasPermission(auth.membership.role, "contacts:view_all")

  let resolvedLeadSourceId = leadSourceId
  if (leadSource && !leadSourceId) {
    const source = await getLeadSourceByIdOrSlug(auth.workspace.id, slugifyLeadSource(leadSource))
    resolvedLeadSourceId = source?.id
  }

  const result = await contactService.findMany({
    workspaceId: auth.workspace.id,
    q: q ? sanitizeSearchQuery(q) : undefined,
    includeArchived,
    page,
    limit,
    cursor,
    ownerId: canViewAll ? ownerId : auth.user!.id,
    leadSourceId: resolvedLeadSourceId,
    canViewAll,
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

export async function POST(req: NextRequest) {
  const ip = getIP(req)
  const rl = await checkRateLimit(`rl:contacts:post:${ip}`)
  if (!rl.isAllowed) {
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
  const email = normalizeEmail(body.email ? sanitizeEmailInput(body.email) : null)
  const phone = normalizePhone(body.phone ? sanitizePhoneNumber(body.phone) : null)
  const name = sanitizeText(formatName(body.name ?? null) ?? '')
  const identities: ContactIdentityInput[] = (body.identities ?? []).map((ident) => ({
    ...ident,
    phone: normalizePhone(ident.phone ?? null),
  }))

  let leadSourceIdValue: string | null = null
  if (body.leadSourceId) {
    const source = await getLeadSourceByIdOrSlug(workspaceId, body.leadSourceId)
    if (!source) return NextResponse.json({ error: "Lead source not found" }, { status: 404 })
    leadSourceIdValue = source.id
  } else if (body.leadSource) {
    const source = await ensureLeadSource(workspaceId, slugifyLeadSource(body.leadSource), body.leadSource)
    leadSourceIdValue = source.id
  }

  const dedupedContact = await findContactByIdentifiers({ workspaceId, email, phone, identities })

  try {
    await assertNoIdentifierConflicts({
      workspaceId,
      contactId: dedupedContact?.id,
      email,
      phone,
      identities,
    })
  } catch (err) {
    if (err instanceof IdentityConflictError) {
      return NextResponse.json({ error: err.message }, { status: 409 })
    }
    throw err
  }

  const data: Prisma.ContactUpdateInput = {
    name,
    phone,
    email,
    owner: body.ownerId ? { connect: { id: body.ownerId } } : undefined,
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
      userId: auth.user.id,
      workspaceId,
    }).catch(() => {})
  } else {
    const created = await prisma.contact.create({
      data: {
        workspaceId,
        name,
        phone,
        email,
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
        userId: auth.user.id,
        workspaceId,
      }),
      recordTimelineEvent({
        workspaceId,
        entityType: TimelineEntityType.contact,
        entityId: contactId,
        type: "contact.created",
        payload: { name: body.name, email, phone },
      }),
    ]).catch(() => {})
  }

  const identityPromise = identities.length
    ? upsertIdentitiesForContact(workspaceId, contactId, identities).catch((err) => {
        if (err instanceof IdentityConflictError) throw err
      })
    : Promise.resolve()

  const customFieldPromise = body.customFields?.length
    ? upsertCustomFieldValues({
        workspaceId,
        entityType: CustomFieldEntityType.contact,
        entityId: contactId,
        values: body.customFields,
      }).catch(() => {})
    : Promise.resolve()

  try {
    await identityPromise
  } catch (err) {
    if (err instanceof IdentityConflictError) {
      return NextResponse.json({ error: err.message }, { status: 409 })
    }
    throw err
  }

  await customFieldPromise

  await invalidateEntityCache("contacts", workspaceId)

  const result = await serializeContact(workspaceId, contactId)
  return NextResponse.json({ contact: result, deduped: Boolean(dedupedContact) })
}
