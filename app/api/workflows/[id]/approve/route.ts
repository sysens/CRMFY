import { NextRequest } from "next/server"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { badRequest, forbidden, jsonSuccess, notFound } from "@/lib/server/responses"
import { workflowDecisionSchema, workflowService } from "@/lib/server/services/workflow"

export const POST = withAuth<{ id: string }>(
  async (req: NextRequest, auth: AuthenticatedContext, params: { id: string }) => {
    if (!(await hasResourceActionForAuth(auth, "workflows", "edit"))) {
      return forbidden("Missing permission: workflows:edit")
    }

    const parsed = workflowDecisionSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return badRequest("Invalid body", parsed.error.flatten().fieldErrors)
    }

    const execution = await workflowService.approve(
      auth.workspace.id,
      params.id,
      parsed.data.approvalId,
      parsed.data.note ?? null
    )
    if (!execution) {
      return notFound("Pending approval topilmadi")
    }

    return jsonSuccess({ execution })
  }
)
