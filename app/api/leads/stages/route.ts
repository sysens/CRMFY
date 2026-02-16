import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { createLeadStage, listLeadStages } from "@/lib/server/lead-stages"
import { validateCsrfToken } from "@/lib/server/csrf"
import { badRequest, forbidden, handleApiError, jsonSuccess } from "@/lib/server/responses"

const createLeadStageSchema = z.object({
  name: z.string().trim().min(1).max(64),
  color: z.string().trim().min(1).max(20).optional(),
})

export const GET = withAuth(async (_req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "leads", "view"))) {
    return forbidden("Missing permission: leads:view")
  }

  const stages = await listLeadStages(auth.workspace.id)
  return jsonSuccess({ stages })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "leads", "edit"))) {
    return forbidden("Missing permission: leads:edit")
  }

  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const parsed = createLeadStageSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten())
  }

  try {
    const stage = await createLeadStage({
      workspaceId: auth.workspace.id,
      creatorId: auth.user.id,
      name: parsed.data.name,
      color: parsed.data.color,
    })
    return jsonSuccess({ stage }, 201)
  } catch (error) {
    return handleApiError(error, "leads.stages.create")
  }
})
