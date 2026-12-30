import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { badRequest, forbidden, jsonSuccess } from "@/lib/server/responses"
import { orgStructureService } from "@/lib/server/services"
import { withOrgStructureErrors } from "../org-structure/_errors"

const createDepartmentSchema = z.object({
  branchId: z.string().trim().min(1),
  name: z.string().trim().min(1).max(100),
})

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "settings", "view"))) {
    return forbidden("Missing permission: settings:view")
  }

  await orgStructureService.listSnapshot(auth.workspace.id)
  const branchId = new URL(req.url).searchParams.get("branchId")
  const departments = await auth.db.department.findMany({
    where: {
      workspaceId: auth.workspace.id,
      ...(branchId ? { branchId } : {}),
    },
    orderBy: [{ branchId: "asc" }, { name: "asc" }],
  })

  return jsonSuccess({ departments })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
    return forbidden("Missing permission: settings:edit")
  }

  const parsed = createDepartmentSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten().fieldErrors)
  }

  return withOrgStructureErrors(async () => {
    const orgUnit = await orgStructureService.create({
      workspaceId: auth.workspace.id,
      type: "DEPARTMENT",
      name: parsed.data.name,
      branchId: parsed.data.branchId,
    })

    return jsonSuccess({ department: { id: orgUnit.compatibility.departmentId, branchId: parsed.data.branchId, name: orgUnit.name } }, 201)
  })
})
