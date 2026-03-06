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
  const canViewSettings = await hasResourceActionForAuth(auth, "settings", "view")
  const canWorkWithEntities =
    (await hasResourceActionForAuth(auth, "contacts", "view")) ||
    (await hasResourceActionForAuth(auth, "contacts", "create")) ||
    (await hasResourceActionForAuth(auth, "contacts", "edit")) ||
    (await hasResourceActionForAuth(auth, "deals", "view")) ||
    (await hasResourceActionForAuth(auth, "deals", "create")) ||
    (await hasResourceActionForAuth(auth, "deals", "edit")) ||
    (await hasResourceActionForAuth(auth, "leads", "view")) ||
    (await hasResourceActionForAuth(auth, "leads", "create")) ||
    (await hasResourceActionForAuth(auth, "leads", "edit")) ||
    (await hasResourceActionForAuth(auth, "universities", "view"))

  if (!(canViewSettings || canWorkWithEntities)) {
    return forbidden("Missing permission to view service types")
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
    const result = await createServiceType(auth.workspace.id, parsed.data.name)
    return jsonSuccess({ serviceType: result.serviceType }, result.created ? 201 : 200)
  } catch (error) {
    if (error instanceof Error && error.message === "invalid_service_type_name") {
      return badRequest("Service type name is invalid")
    }
    throw error
  }
})
