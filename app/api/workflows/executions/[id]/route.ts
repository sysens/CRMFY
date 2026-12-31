import { NextRequest } from "next/server"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { forbidden, jsonSuccess, notFound } from "@/lib/server/responses"
import { workflowService } from "@/lib/server/services/workflow"

export const GET = withAuth<{ id: string }>(
  async (_req: NextRequest, auth: AuthenticatedContext, params: { id: string }) => {
    if (!(await hasResourceActionForAuth(auth, "workflows", "view"))) {
      return forbidden("Missing permission: workflows:view")
    }

    const execution = await workflowService.getExecution(auth.workspace.id, params.id)
    if (!execution) {
      return notFound("Jarayon ishga tushishi topilmadi")
    }

    return jsonSuccess({ execution })
  }
)
