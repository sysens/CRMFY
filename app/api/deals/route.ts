import { TimelineEntityType, CustomFieldEntityType } from "@/lib/shared/prisma-enums"
import { NextRequest } from "next/server"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import {
  getCustomFieldValidationMessage,
} from "@/lib/server/custom-fields"
import {
  getEntityPreferenceErrorMessage,
} from "@/lib/server/entity-preferences"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { DEAL_STAGE_REQUIRED_ERROR } from "@/lib/server/pipeline-scope"
import { dealService } from "@/lib/server/services/deal/deal.service"
import { dealManagementService } from "@/lib/server/services/deal-management.service"
import { slugifyLeadSource } from "@/lib/server/lead-sources"
import { dealCreateSchema, dealSearchSchema } from "@/lib/validations/schemas"
import { badRequest, notFound, forbidden, jsonSuccess } from "@/lib/server/responses"
import { sanitizeSearchQuery } from "@/lib/server/sanitize"
import { isSupportedCurrencyInput } from "@/lib/currency"

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "deals", "view"))) {
    return forbidden("Missing permission: deals:view")
  }

  const url = new URL(req.url)
  const validation = dealSearchSchema.safeParse(Object.fromEntries(url.searchParams))

  if (!validation.success) {
    return badRequest("Invalid search parameters", validation.error.flatten())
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
    return badRequest("Invalid body", parsed.error.flatten())
  }

  const body = parsed.data
  if (body.currency && !isSupportedCurrencyInput(body.currency)) {
    return badRequest("Unsupported currency. Allowed: USD, UZS, RUB, EUR, TR")
  }

  try {
    const deal = await dealManagementService.createDeal(auth, body)
    if (!deal) {
      return notFound("Deal not found")
    }
    return jsonSuccess({ deal })
  } catch (error) {
    if (error instanceof Error) {
      const message = error.message
      if (
        message === "Stage not found" ||
        message === "Contact not found" ||
        message === "Lead source not found"
      ) {
        return notFound(message)
      }
      if (
        message === "Stage does not belong to pipeline" ||
        message === DEAL_STAGE_REQUIRED_ERROR ||
        message === "Owner not in workspace" ||
        error.name === "OwnerNotEligibleError" ||
        message === "Unsupported currency. Allowed: USD, UZS, RUB, EUR, TR"
      ) {
        return badRequest(message)
      }
      if (
        message === "Siz faqat o'zingizga biriktiriladigan bitim yarata olasiz" ||
        message.startsWith("Forbidden")
      ) {
        return forbidden(message)
      }
      const preferenceError = getEntityPreferenceErrorMessage(error)
      if (preferenceError !== "Invalid entity preference input") {
        return badRequest(preferenceError)
      }
      if (error.name === "CustomFieldValidationError") {
        return badRequest(getCustomFieldValidationMessage(error))
      }
    }
    throw error
  }
})
