import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { badRequest, forbidden, jsonSuccess, notFound } from "@/lib/server/responses"
import { orgStructureService } from "@/lib/server/services"
import { withOrgStructureErrors } from "../../org-structure/_errors"

const updateDepartmentSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  branchId: z.string().trim().optional().nullable(),
})

async function resolveDepartmentOrgUnitId(auth: AuthenticatedContext, departmentId: string): Promise<string | null> {
  await orgStructureService.listSnapshot(auth.workspace.id)
  const department = await auth.db.department.findFirst({
    where: { id: departmentId, workspaceId: auth.workspace.id },
    select: { orgUnitId: true },
  })
  return department?.orgUnitId ?? null
}

export const PATCH = withAuth<{ id: string }>(
  async (req: NextRequest, auth: AuthenticatedContext, params: { id: string }) => {
    if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
      return forbidden("Missing permission: settings:edit")
    }

    const parsed = updateDepartmentSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return badRequest("Invalid body", parsed.error.flatten().fieldErrors)
    }

    const orgUnitId = await resolveDepartmentOrgUnitId(auth, params.id)
    if (!orgUnitId) {
      return notFound("Department topilmadi")
    }

    return withOrgStructureErrors(async () => {
      const orgUnit = await orgStructureService.update(auth.workspace.id, orgUnitId, parsed.data)
      if (!orgUnit) {
        return notFound("Department topilmadi")
      }

      return jsonSuccess({
        department: {
          id: params.id,
          branchId: parsed.data.branchId ?? orgUnit.compatibility.branchId,
          name: orgUnit.name,
        },
      })
    })
  }
)

export const DELETE = withAuth<{ id: string }>(
  async (_req: NextRequest, auth: AuthenticatedContext, params: { id: string }) => {
    if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
      return forbidden("Missing permission: settings:edit")
    }

    const orgUnitId = await resolveDepartmentOrgUnitId(auth, params.id)
    if (!orgUnitId) {
      return notFound("Department topilmadi")
    }

    return withOrgStructureErrors(async () => {
      await orgStructureService.delete(auth.workspace.id, orgUnitId)
      return jsonSuccess({ success: true })
    })
  }
)
