import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { badRequest, forbidden, jsonSuccess } from "@/lib/server/responses"
import { orgStructureService } from "@/lib/server/services"
import { withOrgStructureErrors } from "../org-structure/_errors"

const createBranchSchema = z.object({
  name: z.string().trim().min(1).max(100),
  address: z.string().trim().max(255).optional().nullable(),
})

export const GET = withAuth(async (_req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "settings", "view"))) {
    return forbidden("Missing permission: settings:view")
  }

  await orgStructureService.listSnapshot(auth.workspace.id)
  const branches = await auth.db.branch.findMany({
    where: { workspaceId: auth.workspace.id },
    include: {
      _count: {
        select: {
          members: true,
          departments: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
  })

  return jsonSuccess({ branches })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
    return forbidden("Missing permission: settings:edit")
  }

  const parsed = createBranchSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten().fieldErrors)
  }

  return withOrgStructureErrors(async () => {
    const orgUnit = await orgStructureService.create({
      workspaceId: auth.workspace.id,
      type: "BRANCH",
      name: parsed.data.name,
      address: parsed.data.address ?? null,
    })

    return jsonSuccess({ branch: { id: orgUnit.compatibility.branchId, name: orgUnit.name, address: parsed.data.address ?? null } }, 201)
  })
})
