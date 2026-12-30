import { NextRequest } from "next/server"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { invalidateUniversitiesCache } from "@/lib/server/cache/workspace-cache"
import { getProgramDegreeErrorMessage } from "@/lib/server/program-degrees"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { badRequest, forbidden, jsonSuccess } from "@/lib/server/responses"
import { describeCatalogValidationError } from "@/lib/server/university-catalog"
import {
  deleteProgramGroup,
  getProgramGroupErrorMessage,
  programGroupDeleteSchema,
  programGroupUpdateSchema,
  updateProgramGroup,
} from "@/lib/server/university-program-groups"

type Params = { id: string; programId: string }

export const PATCH = withAuth(
  async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
    if (!(await hasResourceActionForAuth(auth, "universities", "edit"))) {
      return forbidden("Missing permission: universities:edit")
    }

    const parsed = programGroupUpdateSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return badRequest(
        describeCatalogValidationError(parsed.error),
        parsed.error.flatten().fieldErrors
      )
    }

    try {
      const programs = await updateProgramGroup({
        workspaceId: auth.workspace.id,
        universityId: params?.id ?? "",
        representativeProgramId: params?.programId ?? "",
        payload: parsed.data,
      })

      await invalidateUniversitiesCache(auth.workspace.id)
      return jsonSuccess({ programs })
    } catch (error) {
      if (error instanceof Error) {
        if (error.message.startsWith("program_degree_")) {
          return badRequest(getProgramDegreeErrorMessage(error))
        }

        if (error.message.startsWith("program_group_")) {
          return badRequest(getProgramGroupErrorMessage(error))
        }
      }

      throw error
    }
  }, { requiredModule: "education" }
)

export const DELETE = withAuth(
  async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
    if (!(await hasResourceActionForAuth(auth, "universities", "delete"))) {
      return forbidden("Missing permission: universities:delete")
    }

    const parsed = programGroupDeleteSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return badRequest(
        describeCatalogValidationError(parsed.error),
        parsed.error.flatten().fieldErrors
      )
    }

    try {
      await deleteProgramGroup({
        workspaceId: auth.workspace.id,
        universityId: params?.id ?? "",
        representativeProgramId: params?.programId ?? "",
        payload: parsed.data,
      })

      await invalidateUniversitiesCache(auth.workspace.id)
      return jsonSuccess({ success: true })
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("program_group_")) {
        return badRequest(getProgramGroupErrorMessage(error))
      }

      throw error
    }
  }, { requiredModule: "education" }
)
