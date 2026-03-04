import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { badRequest, forbidden, jsonSuccess } from "@/lib/server/responses"
import { createServiceType, listServiceTypes } from "@/lib/server/service-types"

const createSchema = z.object({
  name: z.string().trim().min(2).max(80),
})

export const GET = withAuth(async (_req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "settings", "view"))) {
    return forbidden("Missing permission: settings:view")
  }

  const serviceTypes = await listServiceTypes(auth.workspace.id)
  return jsonSuccess({ serviceTypes })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
    return forbidden("Missing permission: settings:edit")
  }

  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
  }

  try {
    const serviceType = await createServiceType(auth.workspace.id, parsed.data.name)
    return jsonSuccess({ serviceType }, 201)
  } catch (error) {
    return badRequest("Service type name is invalid")
  }
})
