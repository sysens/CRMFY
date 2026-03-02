import { NextRequest } from "next/server"
import { z } from "zod"
import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { leadService } from "@/lib/server/services/lead.service"
import { leadSearchSchema } from "@/lib/validations/schemas"
import { prisma } from "@/lib/server/db"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { badRequest, forbidden, jsonSuccess, handleApiError } from "@/lib/server/responses"
import { sanitizeText, sanitizeEmail, sanitizePhoneNumber, sanitizeSearchQuery } from "@/lib/server/sanitize"
import { isValidLeadStage } from "@/lib/server/lead-stages"

export const dynamic = "force-dynamic"

const leadCreateSchema = z.object({
  title: z.string().trim().max(255).optional().nullable(),
  name: z.string().trim().max(255).optional().nullable(),
  phone: z.string().trim().max(50).optional().nullable(),
  email: z.string().trim().email().max(255).optional().nullable(),
  leadSourceId: z.string().trim().min(1).optional().nullable(),
  ownerId: z.string().trim().min(1).optional().nullable(),
  status: z.string().trim().min(1).max(128).optional(),
})
const leadStatusSchema = z.string().trim().min(1).max(128)

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  try {
    if (!(await hasResourceActionForAuth(auth, "leads", "create"))) {
      return forbidden("Missing permission: leads:create")
    }

    const parsedBody = leadCreateSchema.safeParse(await req.json().catch(() => null))
    if (!parsedBody.success) {
      return badRequest("Invalid body", parsedBody.error.flatten())
    }

    const { title, name, phone, email, leadSourceId, ownerId, status } = parsedBody.data
    const normalizedStatus = typeof status === "string" ? status.trim() : undefined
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
    if (leadSourceId) {
      const leadSource = await prisma.leadSource.findFirst({
        where: {
          id: leadSourceId,
          workspaceId: auth.workspace.id,
        },
        select: { id: true },
      })
      if (!leadSource) {
        return badRequest("Lead source not found")
      }
      scopedLeadSourceId = leadSource.id
    }

    const lead = await leadService.create({
      workspaceId: auth.workspace.id,
      title: title ? sanitizeText(title) : null,
      name: name ? sanitizeText(name) : null,
      phone: phone ? sanitizePhoneNumber(phone) : null,
      email: email ? sanitizeEmail(email) : null,
      leadSourceId: scopedLeadSourceId,
      ownerId: finalOwnerId,
      status: normalizedStatus,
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
  if (status) {
    const parsedStatus = leadStatusSchema.safeParse(status)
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
