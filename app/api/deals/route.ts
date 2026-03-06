import { TimelineEntityType, CustomFieldEntityType } from "@prisma/client"
import { NextRequest } from "next/server"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { invalidateDealCache } from "@/lib/server/cache"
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
import { emitEvent, recordTimelineEvent } from "@/lib/server/events"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { getStatusFromStageType, isClosingStatus } from "@/lib/server/services/deal/deal.enums"
import { ensureLeadSource, getLeadSourceByIdOrSlug, slugifyLeadSource } from "@/lib/server/lead-sources"
import { autoAssignDeal } from "@/lib/server/assignment"
import { dealService } from "@/lib/server/services/deal/deal.service"
import { dealCreateSchema, dealSearchSchema } from "@/lib/validations/schemas"
import { badRequest, notFound, forbidden, jsonSuccess } from "@/lib/server/responses"
import { sanitizeSearchQuery } from "@/lib/server/sanitize"
import { serializeEntityWithCustomFields } from "@/lib/server/serialization"
import { isSupportedCurrencyInput, normalizeCurrencyForStorage } from "@/lib/currency"

async function serializeDeal(workspaceId: string, dealId: string) {
  return serializeEntityWithCustomFields(
    CustomFieldEntityType.deal,
    workspaceId,
    () => prisma.deal.findUnique({
      where: { id: dealId, workspaceId },
      include: {
        pipeline: true,
        stage: true,
        contact: true,
        owner: true,
        leadSourceRef: true,
      },
    })
  )
}

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "deals", "view"))) {
    return forbidden("Missing permission: deals:view")
  }

  const url = new URL(req.url)
  const validation = dealSearchSchema.safeParse(Object.fromEntries(url.searchParams))

  if (!validation.success) {
    return badRequest("Invalid search parameters", validation.error.flatten() as Record<string, unknown>)
  }

  const { q, page, limit, pipelineId, stageId, contactId, ownerId, status, leadSource, leadSourceId } = validation.data
  const canViewAllDeals = await hasPermissionForAuth(auth, "deals:view_all")

  const result = await dealService.findMany({
    workspaceId: auth.workspace.id,
    pipelineId,
    stageId,
    contactId,
    ownerId: canViewAllDeals ? ownerId : auth.user.id,
    status,
    q: q ? sanitizeSearchQuery(q) : undefined,
    leadSource: leadSource ? slugifyLeadSource(leadSource) : undefined,
    leadSourceId,
    page,
    limit,
  })

  return jsonSuccess({
    deals: result.data,
    total: result.pagination.total,
    page: result.pagination.page,
    limit: result.pagination.limit,
    totalPages: result.pagination.totalPages,
    nextCursor: result.pagination.nextCursor,
    hasMore: result.pagination.hasMore,
  })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "deals", "create"))) {
    return forbidden("Missing permission: deals:create")
  }

  const parsed = dealCreateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
  }

  const body = parsed.data
  const workspaceId = auth.workspace.id
  if (body.currency && !isSupportedCurrencyInput(body.currency)) {
    return badRequest("Unsupported currency. Allowed: USD, UZS, RUB, EUR, TR")
  }

  let serviceType: Awaited<ReturnType<typeof resolveServiceTypeContext>>
  let educationPreference: Awaited<ReturnType<typeof resolveEducationPreference>>
  try {
    serviceType = await resolveServiceTypeContext({
      workspaceId,
      serviceTypeId: body.serviceTypeId,
    })
    educationPreference = await resolveEducationPreference({
      workspaceId,
      universityId: body.universityId,
      facultyId: body.facultyId,
      programId: body.programId,
    })
  } catch (error) {
    return badRequest(getEntityPreferenceErrorMessage(error))
  }

  const stage = await prisma.stage.findFirst({
    where: { id: body.stageId, workspaceId },
  })
  if (!stage) return notFound("Stage not found")
  if (stage.pipelineId !== body.pipelineId) {
    return badRequest("Stage does not belong to pipeline")
  }

  let contactId = body.contactId
  if (body.contactId) {
    const contact = await prisma.contact.findFirst({ where: { id: body.contactId, workspaceId } })
    if (!contact) return notFound("Contact not found")
  } else if (body.contactName?.trim()) {
    const contact = await prisma.contact.create({
      data: {
        workspaceId,
        name: body.contactName.trim(),
        serviceTypeId: serviceType.id,
        universityId: educationPreference.universityId,
        facultyId: educationPreference.facultyId,
        programId: educationPreference.programId,
      },
    })
    contactId = contact.id
  }

  let ownerId = body.ownerId
  const canEditAllDeals = await hasPermissionForAuth(auth, "deals:edit_all")
  if (!canEditAllDeals) {
    if (ownerId && ownerId !== auth.user.id) {
      return forbidden("Siz faqat o'zingizga biriktiriladigan bitim yarata olasiz")
    }
    ownerId = auth.user.id
  }
  // Yaratuvchi ko'rinishi uchun: owner tanlanmasa, joriy foydalanuvchi owner qilinadi
  if (ownerId == null) ownerId = auth.user.id

  if (ownerId) {
    const member = await prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: ownerId } },
    })
    if (!member) return badRequest("Owner not in workspace")
  }

  let leadSourceIdValue = body.leadSourceId
  let leadSourceSlug = body.leadSource ? slugifyLeadSource(body.leadSource) : undefined
  if (leadSourceIdValue) {
    const source = await getLeadSourceByIdOrSlug(workspaceId, leadSourceIdValue)
    if (!source) return notFound("Lead source not found")
    leadSourceIdValue = source.id
    leadSourceSlug = source.slug
  } else if (leadSourceSlug) {
    const source = await ensureLeadSource(workspaceId, leadSourceSlug, body.leadSource)
    leadSourceIdValue = source.id
    leadSourceSlug = source.slug
  }

  const initialStatus = getStatusFromStageType(stage.stageType)
  try {
    await assertRequiredCustomFields({
      workspaceId,
      entityType: CustomFieldEntityType.deal,
      values: body.customFields ?? [],
      serviceTypeKey: serviceType.key,
    })
  } catch (error) {
    return badRequest(getCustomFieldValidationMessage(error))
  }

  const deal = await prisma.deal.create({
    data: {
      workspaceId,
      pipelineId: body.pipelineId,
      stageId: stage.id,
      contactId: contactId ?? undefined,
      ownerId,
      serviceTypeId: serviceType.id,
      universityId: educationPreference.universityId,
      facultyId: educationPreference.facultyId,
      programId: educationPreference.programId,
      title: body.title.charAt(0).toUpperCase() + body.title.slice(1),
      valueCents: body.valueCents ?? 0,
      currency: normalizeCurrencyForStorage(body.currency),
      leadSource: leadSourceSlug,
      leadSourceId: leadSourceIdValue,
      utmSource: body.utmSource,
      utmMedium: body.utmMedium,
      utmCampaign: body.utmCampaign,
      utmTerm: body.utmTerm,
      utmContent: body.utmContent,
      status: initialStatus,
      ...(isClosingStatus(initialStatus) ? { closedAt: new Date() } : {}),
    },
  })

  if (!ownerId && auth.workspace?.autoAssignLeads) {
    await autoAssignDeal(workspaceId, deal.id)
  }

  if (body.customFields?.length) {
    try {
      await upsertCustomFieldValues({
        workspaceId,
        entityType: CustomFieldEntityType.deal,
        entityId: deal.id,
        values: body.customFields,
        serviceTypeKey: serviceType.key,
      })
    } catch (error) {
      return badRequest(getCustomFieldValidationMessage(error))
    }
  }

  await recordTimelineEvent({
    workspaceId,
    entityType: TimelineEntityType.deal,
    entityId: deal.id,
    type: "deal.created",
    payload: { pipelineId: deal.pipelineId, stageId: deal.stageId },
  })

  await emitEvent({
    name: "deal.created",
    workspaceId,
    entityType: TimelineEntityType.deal,
    entityId: deal.id,
    payload: { pipelineId: deal.pipelineId, stageId: deal.stageId, leadSourceId: deal.leadSourceId },
  })

  await invalidateDealCache(deal.id, workspaceId)

  const result = await serializeDeal(workspaceId, deal.id)
  return jsonSuccess({ deal: result })
})
