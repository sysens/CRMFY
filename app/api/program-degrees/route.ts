import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { validateCsrfToken } from "@/lib/server/csrf"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import {
  createProgramDegree,
  getProgramDegreeErrorMessage,
  listProgramDegrees,
} from "@/lib/server/program-degrees"
import { badRequest, forbidden, handleApiError, jsonSuccess } from "@/lib/server/responses"
import { describeCatalogValidationError } from "@/lib/server/university-catalog"

const createProgramDegreeSchema = z.object({
  name: z.string().trim().min(1).max(120),
})

export const GET = withAuth(async (_req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "universities", "view"))) {
    return forbidden("Missing permission: universities:view")
  }

  const degrees = await listProgramDegrees(auth.workspace.id)
  return jsonSuccess({ degrees })
}, { requiredModule: "education" })

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "universities", "edit"))) {
    return forbidden("Missing permission: universities:edit")
  }

  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const parsed = createProgramDegreeSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest(describeCatalogValidationError(parsed.error), parsed.error.flatten())
  }

  try {
    const degree = await createProgramDegree({
      workspaceId: auth.workspace.id,
      name: parsed.data.name,
    })
    return jsonSuccess({ degree }, 201)
  } catch (error) {
    if (error instanceof Error) {
      return badRequest(getProgramDegreeErrorMessage(error))
    }
    return handleApiError(error, "programDegrees.create")
  }
}, { requiredModule: "education" })
