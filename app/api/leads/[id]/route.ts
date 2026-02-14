import { NextRequest, NextResponse } from "next/server"
import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { notFound, forbidden, handleApiError, jsonSuccess } from "@/lib/server/responses"
import { canAccessEntity, hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { leadService } from "@/lib/server/services/lead.service"
import { z } from "zod"

export const dynamic = "force-dynamic"

interface RouteParams {
  id: string
}

const updateLeadSchema = z.object({
  status: z.string().optional(),
  title: z.string().optional(),
  name: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().email().optional().nullable(),
  ownerId: z.string().optional(),
  leadSourceId: z.string().optional().nullable(),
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

    const updateInput = canEditAll
      ? parsed.data
      : {
          ...parsed.data,
          ownerId: undefined,
        }

    const lead = await leadService.update(id, auth.workspace.id, updateInput)
    return jsonSuccess(lead)
  } catch (error: unknown) {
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
  } catch (error: unknown) {
    return handleApiError(error, "leads/[id]/DELETE")
  }
})
