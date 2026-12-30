import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { mapLegacyLeadStatusesToColumns } from "@/lib/server/lead-columns"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import {
  ADMIN_ONLY_LEAD_STAGE_IDS,
  createLeadStage,
  getLeadStageErrorMessage,
  listLeadStages,
} from "@/lib/server/lead-stages"
import { validateCsrfToken } from "@/lib/server/csrf"
import { badRequest, forbidden, handleApiError, jsonSuccess } from "@/lib/server/responses"
import { ensurePipelineScope } from "@/lib/server/pipeline-scope"

const createLeadStageSchema = z.object({
  name: z.string().trim().min(1).max(64),
  color: z.string().trim().min(1).max(20).optional(),
  order: z.number().int().min(0).optional(),
  pipelineId: z.string().trim().min(1),
})

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "lead_stages", "view"))) {
    return forbidden("Missing permission: lead_stages:view")
  }

  const url = new URL(req.url)
  const pipelineId = url.searchParams.get("pipelineId") || undefined

  if (pipelineId) {
    const pipelineScope = await ensurePipelineScope(auth, auth.workspace.id, pipelineId)
    if (pipelineScope.failure) {
      return NextResponse.json({ error: pipelineScope.failure.error }, { status: pipelineScope.failure.status })
    }
  }

  const stages = await listLeadStages(auth.workspace.id, pipelineId)

  // Admin-only bosqichlarni (masalan, UNASSIGNED = "Saralanmaganlar")
  // faqat workspace admin yoki leads:view_all permission egasiga ko'rsatamiz.
  const isAdmin = auth.membership?.role === "admin"
  const canViewAll = isAdmin || (await hasPermissionForAuth(auth, "leads:view_all"))
  const filteredStages = canViewAll
    ? stages
    : stages.filter((stage) => !ADMIN_ONLY_LEAD_STAGE_IDS.has(stage.id))

  return jsonSuccess({
    stages: filteredStages,
    // Lid oynasi semantik statusni (NEW, JUNK...) board'dagi ustun nomi bilan ko'rsatishi uchun
    statusColumns: Object.fromEntries(mapLegacyLeadStatusesToColumns(stages)),
  })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "lead_stages", "create"))) {
    return forbidden("Missing permission: lead_stages:create")
  }

  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const parsed = createLeadStageSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten())
  }

  const pipelineScope = await ensurePipelineScope(auth, auth.workspace.id, parsed.data.pipelineId)
  if (pipelineScope.failure) {
    return NextResponse.json({ error: pipelineScope.failure.error }, { status: pipelineScope.failure.status })
  }

  try {
    const stage = await createLeadStage({
      workspaceId: auth.workspace.id,
      creatorId: auth.user.id,
      name: parsed.data.name,
      color: parsed.data.color,
      order: parsed.data.order,
      pipelineId: parsed.data.pipelineId,
    })
    await createAuditLog({
      action: AuditAction.CREATE,
      entityType: "stage",
      entityId: stage.id,
      payload: parsed.data,
      userId: auth.user.id,
      workspaceId: auth.workspace.id,
      req,
    })
    return jsonSuccess({ stage }, 201)
  } catch (error) {
    if (error instanceof Error) {
      return badRequest(getLeadStageErrorMessage(error))
    }
    return handleApiError(error, "leads.stages.create")
  }
})
