import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { badRequest, forbidden, jsonSuccess } from "@/lib/server/responses"
import { orgStructureService } from "@/lib/server/services"

const createSchema = z.object({
  parentId: z.string().trim().optional().nullable(),
  type: z.enum(["BRANCH", "DEPARTMENT", "TEAM", "POSITION", "CUSTOM"]),
  name: z.string().trim().min(1).max(120),
  managerUserId: z.string().trim().optional().nullable(),
  sortOrder: z.number().int().optional(),
  isActive: z.boolean().optional(),
  branchId: z.string().trim().optional().nullable(),
  address: z.string().trim().max(255).optional().nullable(),
})

export const GET = withAuth(async (_req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "settings", "view"))) {
    return forbidden("Missing permission: settings:view")
  }

  const snapshot = await orgStructureService.listSnapshot(auth.workspace.id)
  return jsonSuccess(snapshot)
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
    return forbidden("Missing permission: settings:edit")
  }

  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten().fieldErrors)
  }

  const orgUnit = await orgStructureService.create({
    workspaceId: auth.workspace.id,
    parentId: parsed.data.parentId ?? null,
    type: parsed.data.type,
    name: parsed.data.name,
    managerUserId: parsed.data.managerUserId ?? null,
    sortOrder: parsed.data.sortOrder,
    isActive: parsed.data.isActive,
    branchId: parsed.data.branchId ?? null,
    address: parsed.data.address ?? null,
  })

  return jsonSuccess({ orgUnit }, 201)
})
