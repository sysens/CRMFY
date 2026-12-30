import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { validateCsrfToken } from "@/lib/server/csrf"
import { getLeadStageErrorMessage, reorderLeadStages } from "@/lib/server/lead-stages"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { ensurePipelineScope } from "@/lib/server/pipeline-scope"
import { badRequest, forbidden, handleApiError, jsonSuccess } from "@/lib/server/responses"

const MAX_REORDER_STAGES = 100

const reorderLeadStagesSchema = z.object({
  pipelineId: z.string().trim().min(1),
  orderedIds: z
    .array(z.string().trim().min(1))
    .min(1)
    .max(MAX_REORDER_STAGES)
    .refine((ids) => new Set(ids).size === ids.length, "orderedIds takrorlanmasligi kerak"),
})

/** POST /api/leads/stages/reorder — lid voronkasi ustunlari tartibini bitta tranzaksiyada saqlaydi */
export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "lead_stages", "edit"))) {
    return forbidden("Missing permission: lead_stages:edit")
  }

  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const parsed = reorderLeadStagesSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten())
  }

  const { pipelineId, orderedIds } = parsed.data
  const pipelineScope = await ensurePipelineScope(auth, auth.workspace.id, pipelineId)
  if (pipelineScope.failure) {
    return NextResponse.json({ error: pipelineScope.failure.error }, { status: pipelineScope.failure.status })
  }

  try {
    await reorderLeadStages({ workspaceId: auth.workspace.id, creatorId: auth.user.id, pipelineId, orderedIds })
    await createAuditLog({
      action: AuditAction.UPDATE,
      entityType: "stage",
      payload: { pipelineId, orderedIds },
      userId: auth.user.id,
      workspaceId: auth.workspace.id,
      req,
    })
    return jsonSuccess({ orderedIds })
  } catch (error) {
    if (error instanceof Error) {
      return badRequest(getLeadStageErrorMessage(error))
    }
    return handleApiError(error, "leads.stages.reorder")
  }
})
