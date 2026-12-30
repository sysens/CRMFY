import { NextRequest } from "next/server"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { recordAuditLog } from "@/lib/server/audit-logger"
import { badRequest, jsonSuccess } from "@/lib/server/responses"
import { workflowFormSubmissionSchema, workflowService } from "@/lib/server/services/workflow"
import { getWorkflowActor, workflowErrorResponse } from "../../_helpers"

/**
 * Workflow form so'rovini to'ldirish. Ruxsat so'rov maqsadiga qarab beriladi (biriktirilgan xodim,
 * org unit rahbari yoki workspace admini) — servisda tekshiriladi.
 * `[id]` — workflow ID; form so'rovi shu workflow va joriy workspace'ga tegishli bo'lishi shart.
 */
export const POST = withAuth<{ id: string }>(
  async (req: NextRequest, auth: AuthenticatedContext, params: { id: string }) => {
    const parsed = workflowFormSubmissionSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return badRequest(parsed.error.issues[0].message, parsed.error.flatten().fieldErrors)
    }

    try {
      const execution = await workflowService.submitForm(
        auth.workspace.id,
        params.id,
        parsed.data.formRequestId,
        parsed.data.submission,
        getWorkflowActor(auth)
      )

      await recordAuditLog({
        workspaceId: auth.workspace.id,
        userId: auth.user.id,
        action: "workflow.form.submitted",
        entityType: "workflow_form_request",
        entityId: parsed.data.formRequestId,
        payload: { workflowId: params.id, executionId: execution?.id ?? null },
        req,
      })

      return jsonSuccess({ execution })
    } catch (error) {
      const response = workflowErrorResponse(error)
      if (response) {
        return response
      }
      throw error
    }
  }
)
