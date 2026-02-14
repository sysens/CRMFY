import { NextRequest } from "next/server"
import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { leadService } from "@/lib/server/services/lead.service"
import { leadSearchSchema } from "@/lib/validations/schemas"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { badRequest, forbidden, jsonSuccess, handleApiError } from "@/lib/server/responses"
import { sanitizeText, sanitizeEmail, sanitizePhoneNumber, sanitizeSearchQuery } from "@/lib/server/sanitize"

export const dynamic = "force-dynamic"

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  try {
    if (!(await hasResourceActionForAuth(auth, "leads", "create"))) {
      return forbidden("Missing permission: leads:create")
    }

    const body = await req.json()
    const { title, name, phone, email, leadSourceId, ownerId } = body
    const requestedOwnerId = typeof ownerId === "string" && ownerId.trim() ? ownerId : undefined
    const canEditAllLeads = await hasPermissionForAuth(auth, "leads:edit_all")

    if (!canEditAllLeads && requestedOwnerId && requestedOwnerId !== auth.user.id) {
      return forbidden("Siz faqat o'zingizga biriktiriladigan lid yarata olasiz")
    }

    const lead = await leadService.create({
      workspaceId: auth.workspace.id,
      title: title ? sanitizeText(title) : null,
      name: name ? sanitizeText(name) : null,
      phone: phone ? sanitizePhoneNumber(phone) : null,
      email: email ? sanitizeEmail(email) : null,
      leadSourceId,
      ownerId: canEditAllLeads ? requestedOwnerId || auth.user.id : auth.user.id,
    })

    return jsonSuccess(lead)
  } catch (err) {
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

  return jsonSuccess({
    leads: result.data,
    total: result.pagination.total,
    page: result.pagination.page,
    limit: result.pagination.limit,
    totalPages: result.pagination.totalPages,
    nextCursor: result.pagination.nextCursor,
    hasMore: result.pagination.hasMore,
  })
})
