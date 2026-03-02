import { NextRequest, NextResponse } from "next/server"
import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { notFound, forbidden, handleApiError, jsonSuccess } from "@/lib/server/responses"
import { canAccessEntity, hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { leadService } from "@/lib/server/services/lead.service"
import { sanitizeEmail, sanitizePhoneNumber, sanitizeText } from "@/lib/server/sanitize"
import { isValidLeadStage } from "@/lib/server/lead-stages"
import { z } from "zod"

export const dynamic = "force-dynamic"

interface RouteParams {
  id: string
}

const updateLeadSchema = z.object({
  status: z.string().trim().min(1).max(128).optional(),
  title: z.string().trim().max(255).optional(),
  name: z.string().trim().max(255).optional(),
  phone: z.string().trim().max(50).optional(),
  email: z.string().trim().email().max(255).optional().nullable(),
  ownerId: z.string().trim().min(1).optional(),
  leadSourceId: z.string().trim().min(1).optional().nullable(),
})

export const GET = withAuth<RouteParams>(async (req, auth, params) => {
  if (!(await hasResourceActionForAuth(auth, "leads", "view"))) {
    return forbidden("Missing permission: leads:view")
  }

  const { id } = params!

  const lead = await leadService.findById(id, auth.workspace.id)
  if (!lead) return notFound("Lead not found")

  if (!(await canAccessEntity(auth, lead, "leads:view_all"))) {
    return forbidden("No access to this lead")
  }

  return jsonSuccess(lead)
})

export const PATCH = withAuth<RouteParams>(async (req, auth, params) => {
  if (!(await hasResourceActionForAuth(auth, "leads", "edit"))) {
    return forbidden("Missing permission: leads:edit")
  }

  const { id } = params!

  try {
    const body = await req.json().catch(() => ({}))
    const parsed = updateLeadSchema.safeParse(body)

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid body", issues: parsed.error.flatten() },
        { status: 400 }
      )
    }

    const existingLead = await leadService.findById(id, auth.workspace.id)
    if (!existingLead) return notFound("Lead not found")

    if (!(await canAccessEntity(auth, existingLead, "leads:edit_all"))) {
      return forbidden("No permission to edit this lead")
    }

    const canEditAll = await hasPermissionForAuth(auth, "leads:edit_all")
    if (!canEditAll && parsed.data.ownerId && parsed.data.ownerId !== auth.user.id) {
      return forbidden("Siz lidni boshqa xodimga o'tkaza olmaysiz")
    }

    const sanitizedTitle = parsed.data.title !== undefined ? sanitizeText(parsed.data.title) : undefined
    const sanitizedName = parsed.data.name !== undefined ? sanitizeText(parsed.data.name) : undefined
    const sanitizedPhone = parsed.data.phone !== undefined ? sanitizePhoneNumber(parsed.data.phone) : undefined
    const sanitizedEmail = parsed.data.email !== undefined && parsed.data.email !== null
      ? sanitizeEmail(parsed.data.email)
      : parsed.data.email
    const normalizedStatus = parsed.data.status?.trim()

    if (normalizedStatus && !(await isValidLeadStage(auth.workspace.id, normalizedStatus))) {
      return forbidden("Lead bosqichi topilmadi")
    }

    if (parsed.data.ownerId) {
      const ownerMembership = await prisma.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId: auth.workspace.id,
            userId: parsed.data.ownerId,
          },
        },
        select: { userId: true },
      })
      if (!ownerMembership) {
        return forbidden("Owner not in workspace")
      }
    }

    if (parsed.data.leadSourceId) {
      const source = await prisma.leadSource.findFirst({
        where: {
          id: parsed.data.leadSourceId,
          workspaceId: auth.workspace.id,
        },
        select: { id: true },
      })
      if (!source) {
        return forbidden("Lead source not found")
      }
    }

    const updateInput = canEditAll
      ? {
          ...parsed.data,
          status: normalizedStatus,
          title: sanitizedTitle,
          name: sanitizedName,
          phone: sanitizedPhone,
          email: sanitizedEmail,
        }
      : {
          ...parsed.data,
          status: normalizedStatus,
          title: sanitizedTitle,
          name: sanitizedName,
          phone: sanitizedPhone,
          email: sanitizedEmail,
          ownerId: undefined,
        }

    const lead = await leadService.update(id, auth.workspace.id, updateInput)
    return jsonSuccess(lead)
  } catch (error) {
    return handleApiError(error, "leads/[id]/PATCH")
  }
})

export const DELETE = withAuth<RouteParams>(async (req, auth, params) => {
  if (!(await hasResourceActionForAuth(auth, "leads", "delete"))) {
    return forbidden("Missing permission: leads:delete")
  }

  const { id } = params!

  try {
    const existingLead = await leadService.findById(id, auth.workspace.id)
    if (!existingLead) return notFound("Lead not found")

    if (!(await canAccessEntity(auth, existingLead, "leads:delete_all"))) {
      return forbidden("No permission to delete this lead")
    }

    await leadService.delete(id, auth.workspace.id)
    return jsonSuccess({ success: true })
  } catch (error) {
    return handleApiError(error, "leads/[id]/DELETE")
  }
})
