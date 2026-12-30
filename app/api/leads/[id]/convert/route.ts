import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { leadService } from "@/lib/server/services/lead.service"
import {
  LEAD_ALREADY_CONVERTED_ERROR,
  leadManagementService,
} from "@/lib/server/services/lead-management.service"
import { canAccessLead } from "@/lib/server/services/lead-access"

export const dynamic = "force-dynamic"

interface RouteParams {
  id: string
}

const convertLeadSchema = z.object({
  pipelineId: z.string().trim().min(1),
  stageId: z.string().trim().min(1),
  ownerId: z.string().trim().min(1).optional().nullable(),
})

export const POST = withAuth<RouteParams>(async (req: NextRequest, auth: AuthenticatedContext, params) => {
  if (!(await hasResourceActionForAuth(auth, "leads", "edit"))) {
    return NextResponse.json({ error: "Missing permission: leads:edit" }, { status: 403 })
  }
  if (!(await hasPermissionForAuth(auth, "deals:create"))) {
    return NextResponse.json({ error: "Missing permission: deals:create" }, { status: 403 })
  }

  const body = await req.json().catch(() => null)
  const parsedBody = convertLeadSchema.safeParse(body)
  if (!parsedBody.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsedBody.error.flatten() }, { status: 400 })
  }

  const { id } = params!
  const { pipelineId, stageId, ownerId } = parsedBody.data
  const workspaceId = auth.workspace.id

  const lead = await leadService.findById(id, workspaceId)
  if (!lead) return NextResponse.json({ error: "Lead not found" }, { status: 404 })

  if (!(await canAccessLead(auth, lead, "leads:edit_all"))) {
    return NextResponse.json({ error: "No permission to convert this lead" }, { status: 403 })
  }

  try {
    const created = await leadManagementService.convertLead(auth, id, pipelineId, stageId, ownerId ?? null)
    await createAuditLog({
      action: AuditAction.CREATE,
      entityType: "deal",
      entityId: created.id,
      payload: { convertedFromLeadId: id, pipelineId, stageId },
      userId: auth.user.id,
      workspaceId,
      req,
    })

    return NextResponse.json({ success: true, dealId: created.id })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Xatolik yuz berdi"
    if (message === LEAD_ALREADY_CONVERTED_ERROR) {
      return NextResponse.json({ error: message, code: "LEAD_ALREADY_CONVERTED" }, { status: 409 })
    }
    if (message === "Lead not found" || message === "Stage not found") {
      return NextResponse.json({ error: message }, { status: 404 })
    }
    if (message.startsWith("Forbidden")) {
      return NextResponse.json({ error: message }, { status: 403 })
    }
    return NextResponse.json({ error: message }, { status: 400 })
  }
})
