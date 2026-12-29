import { NextRequest } from "next/server"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { invalidateUniversitiesCache } from "@/lib/server/cache/workspace-cache"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { badRequest, forbidden, jsonSuccess } from "@/lib/server/responses"
import {
  createProgramGroup,
  getProgramGroupErrorMessage,
  programGroupPayloadSchema,
} from "@/lib/server/university-program-groups"
import { getProgramDegreeErrorMessage } from "@/lib/server/program-degrees"

type Params = { id: string }

export const POST = withAuth(
  async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
    if (!(await hasResourceActionForAuth(auth, "universities", "edit"))) {
      return forbidden("Missing permission: universities:edit")
    }

    const parsed = programGroupPayloadSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return badRequest("Invalid body", parsed.error.flatten().fieldErrors)
    }

    try {
      const programs = await createProgramGroup({
        workspaceId: auth.workspace.id,
        universityId: params?.id ?? "",
        payload: parsed.data,
      })

      await invalidateUniversitiesCache(auth.workspace.id)
      return jsonSuccess({ programs }, 201)
    } catch (error) {
      if (error instanceof Error) {
        if (error.message.startsWith("program_degree_")) {
          return badRequest(getProgramDegreeErrorMessage(error))
        }

        return badRequest(getProgramGroupErrorMessage(error))
      }

      throw error
    }
  }, { requiredModule: "education" }
)
