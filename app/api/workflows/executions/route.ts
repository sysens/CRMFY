import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { badRequest, forbidden, jsonSuccess } from "@/lib/server/responses"
import { workflowService } from "@/lib/server/services/workflow"

const querySchema = z.object({
  workflowId: z.string().trim().optional(),
  status: z.string().trim().optional(),
})

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "workflows", "view"))) {
    return forbidden("Missing permission: workflows:view")
  }

  const parsed = querySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams))
  if (!parsed.success) {
    return badRequest("Invalid query", parsed.error.flatten().fieldErrors)
  }

  const executions = await workflowService.listExecutions(
    auth.workspace.id,
    parsed.data.workflowId,
    parsed.data.status
  )

  return jsonSuccess({ executions })
})
