import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { badRequest, forbidden, jsonSuccess, notFound } from "@/lib/server/responses"
import { orgStructureService } from "@/lib/server/services"
import { withOrgStructureErrors } from "../../org-structure/_errors"

const updateBranchSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  address: z.string().trim().max(255).optional().nullable(),
})

async function resolveBranchOrgUnitId(auth: AuthenticatedContext, branchId: string): Promise<string | null> {
  await orgStructureService.listSnapshot(auth.workspace.id)
  const branch = await auth.db.branch.findFirst({
    where: { id: branchId, workspaceId: auth.workspace.id },
    select: { orgUnitId: true },
  })
  return branch?.orgUnitId ?? null
}

export const PATCH = withAuth<{ id: string }>(
  async (req: NextRequest, auth: AuthenticatedContext, params: { id: string }) => {
    if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
      return forbidden("Missing permission: settings:edit")
    }

    const parsed = updateBranchSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return badRequest("Invalid body", parsed.error.flatten().fieldErrors)
    }

    const orgUnitId = await resolveBranchOrgUnitId(auth, params.id)
    if (!orgUnitId) {
      return notFound("Branch topilmadi")
    }

    return withOrgStructureErrors(async () => {
      const orgUnit = await orgStructureService.update(auth.workspace.id, orgUnitId, parsed.data)
      if (!orgUnit) {
        return notFound("Branch topilmadi")
      }

      return jsonSuccess({ branch: { id: params.id, name: orgUnit.name, address: parsed.data.address ?? null } })
    })
  }
)

export const DELETE = withAuth<{ id: string }>(
  async (_req: NextRequest, auth: AuthenticatedContext, params: { id: string }) => {
    if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
      return forbidden("Missing permission: settings:edit")
    }

    const orgUnitId = await resolveBranchOrgUnitId(auth, params.id)
    if (!orgUnitId) {
      return notFound("Branch topilmadi")
    }

    return withOrgStructureErrors(async () => {
      await orgStructureService.delete(auth.workspace.id, orgUnitId)
      return jsonSuccess({ success: true })
    })
  }
)
