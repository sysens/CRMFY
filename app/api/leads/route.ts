import { NextRequest } from "next/server"
import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { leadService } from "@/lib/server/services/lead.service"
import { leadSearchSchema } from "@/lib/validations/schemas"
import { badRequest, jsonSuccess, handleApiError } from "@/lib/server/responses"
import { sanitizeText, sanitizeEmail, sanitizePhoneNumber, sanitizeSearchQuery } from "@/lib/server/sanitize"

export const dynamic = "force-dynamic"

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  try {
    const body = await req.json()
    const { title, name, phone, email, leadSourceId, ownerId } = body

    const lead = await leadService.create({
      workspaceId: auth.workspace.id,
      title: title ? sanitizeText(title) : null,
      name: name ? sanitizeText(name) : null,
      phone: phone ? sanitizePhoneNumber(phone) : null,
      email: email ? sanitizeEmail(email) : null,
      leadSourceId,
      ownerId: ownerId || auth.user.id,
    })

    return jsonSuccess(lead)
  } catch (err) {
    return handleApiError(err, "leads.create")
  }
})

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const url = new URL(req.url)
  const validation = leadSearchSchema.safeParse(Object.fromEntries(url.searchParams))

  if (!validation.success) {
    return badRequest("Invalid search parameters", validation.error.flatten() as Record<string, unknown>)
  }

  const { q, page, limit, status, leadSourceId, ownerId } = validation.data

  const result = await leadService.findMany({
    workspaceId: auth.workspace.id,
    q: q ? sanitizeSearchQuery(q) : undefined,
    status,
    leadSourceId,
    ownerId,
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
