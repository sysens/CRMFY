import { NextRequest } from "next/server"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { badRequest, forbidden, jsonSuccess, notFound } from "@/lib/server/responses"
import { workflowFormSubmissionSchema, workflowService } from "@/lib/server/services/workflow"

export const POST = withAuth<{ id: string }>(
  async (req: NextRequest, auth: AuthenticatedContext, params: { id: string }) => {
    if (!(await hasResourceActionForAuth(auth, "workflows", "edit"))) {
      return forbidden("Missing permission: workflows:edit")
    }

    const parsed = workflowFormSubmissionSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return badRequest("Invalid body", parsed.error.flatten().fieldErrors)
    }

    const execution = await workflowService.submitForm(
      auth.workspace.id,
      params.id,
      parsed.data.formRequestId,
      parsed.data.submission
    )
    if (!execution) {
      return notFound("Pending form request topilmadi")
    }

    return jsonSuccess({ execution })
  }
)
