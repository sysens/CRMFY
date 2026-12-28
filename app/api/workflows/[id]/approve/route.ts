import { NextRequest } from "next/server"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { recordAuditLog } from "@/lib/server/audit-logger"
import { badRequest, jsonSuccess } from "@/lib/server/responses"
import { workflowDecisionSchema, workflowService } from "@/lib/server/services/workflow"
import { getWorkflowActor, workflowErrorResponse } from "../../_helpers"

/**
 * Approval'ni tasdiqlash. Ruxsat `workflows:edit` emas, approval maqsadiga qarab beriladi:
 * faqat biriktirilgan xodim, biriktirilgan org unit rahbari yoki workspace admini (servisda tekshiriladi).
 * `[id]` — workflow ID; approval shu workflow va joriy workspace'ga tegishli bo'lishi shart.
 */
export const POST = withAuth<{ id: string }>(
  async (req: NextRequest, auth: AuthenticatedContext, params: { id: string }) => {
    const parsed = workflowDecisionSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return badRequest("Invalid body", parsed.error.flatten().fieldErrors)
    }

    try {
      const execution = await workflowService.approve(
        auth.workspace.id,
        params.id,
        parsed.data.approvalId,
        parsed.data.note ?? null,
        getWorkflowActor(auth)
      )

      await recordAuditLog({
        workspaceId: auth.workspace.id,
        userId: auth.user.id,
        action: "workflow.approval.approved",
        entityType: "workflow_approval",
        entityId: parsed.data.approvalId,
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
