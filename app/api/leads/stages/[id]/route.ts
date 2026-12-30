import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { validateCsrfToken } from "@/lib/server/csrf"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import {
  deleteLeadStage,
  getLeadStageErrorMessage,
  updateLeadStage,
} from "@/lib/server/lead-stages"
import { badRequest, forbidden, handleApiError, jsonSuccess } from "@/lib/server/responses"
import { ensurePipelineScope } from "@/lib/server/pipeline-scope"

const updateLeadStageSchema = z.object({
  name: z.string().trim().min(1).max(64),
  color: z.string().trim().min(1).max(20).optional(),
  order: z.number().int().min(0).optional(),
  pipelineId: z.string().trim().min(1),
})

const deleteLeadStageSchema = z.object({
  pipelineId: z.string().trim().min(1),
})

type Params = { id: string }

export const PATCH = withAuth(
  async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
    if (!(await hasResourceActionForAuth(auth, "lead_stages", "edit"))) {
      return forbidden("Missing permission: lead_stages:edit")
    }

    const csrf = await validateCsrfToken(req)
    if (!csrf.valid) {
      return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
    }

    const parsed = updateLeadStageSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return badRequest("Invalid body", parsed.error.flatten())
    }

    const pipelineScope = await ensurePipelineScope(auth, auth.workspace.id, parsed.data.pipelineId)
    if (pipelineScope.failure) {
      return NextResponse.json({ error: pipelineScope.failure.error }, { status: pipelineScope.failure.status })
    }

    try {
      const stage = await updateLeadStage({
        workspaceId: auth.workspace.id,
        stageId: params?.id ?? "",
        name: parsed.data.name,
        color: parsed.data.color,
        order: parsed.data.order,
        pipelineId: parsed.data.pipelineId,
      })
      await createAuditLog({
        action: AuditAction.UPDATE,
        entityType: "stage",
        entityId: params?.id,
        payload: parsed.data,
        userId: auth.user.id,
        workspaceId: auth.workspace.id,
        req,
      })
      return jsonSuccess({ stage })
    } catch (error) {
      if (error instanceof Error) {
        return badRequest(getLeadStageErrorMessage(error))
      }
      return handleApiError(error, "leads.stages.update")
    }
  }
)

export const DELETE = withAuth(
  async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
    if (!(await hasResourceActionForAuth(auth, "lead_stages", "delete"))) {
      return forbidden("Missing permission: lead_stages:delete")
    }

    const csrf = await validateCsrfToken(req)
    if (!csrf.valid) {
      return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
    }

    const parsed = deleteLeadStageSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return badRequest("Invalid body", parsed.error.flatten())
    }

    const pipelineScope = await ensurePipelineScope(auth, auth.workspace.id, parsed.data.pipelineId)
    if (pipelineScope.failure) {
      return NextResponse.json({ error: pipelineScope.failure.error }, { status: pipelineScope.failure.status })
    }

    try {
      const result = await deleteLeadStage({
        workspaceId: auth.workspace.id,
        stageId: params?.id ?? "",
        pipelineId: parsed.data.pipelineId,
      })
      await createAuditLog({
        action: AuditAction.DELETE,
        entityType: "stage",
        entityId: params?.id,
        payload: { pipelineId: parsed.data.pipelineId, ...result },
        userId: auth.user.id,
        workspaceId: auth.workspace.id,
        req,
      })
      return jsonSuccess(result)
    } catch (error) {
      if (error instanceof Error && error.message === "lead_stage_has_deals") {
        return NextResponse.json(
          { error: getLeadStageErrorMessage(error), code: "STAGE_HAS_ACTIVE_DEALS" },
          { status: 409 }
        )
      }
      if (error instanceof Error) {
        return badRequest(getLeadStageErrorMessage(error))
      }
      return handleApiError(error, "leads.stages.delete")
    }
  }
)
