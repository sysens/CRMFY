import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { validateCsrfToken } from "@/lib/server/csrf"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import {
  deleteProgramDegree,
  getProgramDegreeErrorMessage,
  updateProgramDegree,
} from "@/lib/server/program-degrees"
import { badRequest, forbidden, handleApiError, jsonSuccess } from "@/lib/server/responses"
import { describeCatalogValidationError } from "@/lib/server/university-catalog"

const updateProgramDegreeSchema = z.object({
  name: z.string().trim().min(1).max(120),
})

type Params = { id: string }

export const PATCH = withAuth(
  async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
    if (!(await hasResourceActionForAuth(auth, "universities", "edit"))) {
      return forbidden("Missing permission: universities:edit")
    }

    const csrf = await validateCsrfToken(req)
    if (!csrf.valid) {
      return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
    }

    const parsed = updateProgramDegreeSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return badRequest(describeCatalogValidationError(parsed.error), parsed.error.flatten())
    }

    try {
      const degree = await updateProgramDegree({
        workspaceId: auth.workspace.id,
        degreeId: params?.id ?? "",
        name: parsed.data.name,
      })
      return jsonSuccess({ degree })
    } catch (error) {
      if (error instanceof Error) {
        return badRequest(getProgramDegreeErrorMessage(error))
      }
      return handleApiError(error, "programDegrees.update")
    }
  }, { requiredModule: "education" }
)

export const DELETE = withAuth(
  async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
    if (!(await hasResourceActionForAuth(auth, "universities", "delete"))) {
      return forbidden("Missing permission: universities:delete")
    }

    const csrf = await validateCsrfToken(req)
    if (!csrf.valid) {
      return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
    }

    try {
      const result = await deleteProgramDegree({
        workspaceId: auth.workspace.id,
        degreeId: params?.id ?? "",
      })
      return jsonSuccess(result)
    } catch (error) {
      if (error instanceof Error) {
        return badRequest(getProgramDegreeErrorMessage(error))
      }
      return handleApiError(error, "programDegrees.delete")
    }
  }, { requiredModule: "education" }
)
