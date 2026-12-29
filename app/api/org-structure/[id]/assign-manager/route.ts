import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { badRequest, forbidden, jsonSuccess, notFound } from "@/lib/server/responses"
import { orgStructureService } from "@/lib/server/services"

import { withOrgStructureErrors } from "../../_errors"

const assignSchema = z.object({
  managerUserId: z.string().trim().optional().nullable(),
})

export const POST = withAuth<{ id: string }>(
  async (req: NextRequest, auth: AuthenticatedContext, params: { id: string }) => {
    if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
      return forbidden("Missing permission: settings:edit")
    }

    const parsed = assignSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return badRequest("Invalid body", parsed.error.flatten().fieldErrors)
    }

    const managerUserId = parsed.data.managerUserId ?? null
    return withOrgStructureErrors(async () => {
      const orgUnit = await orgStructureService.assignManager(auth.workspace.id, params.id, managerUserId)
      if (!orgUnit) {
        return notFound("Org unit topilmadi")
      }

      return jsonSuccess({ orgUnit })
    })
  }
)
