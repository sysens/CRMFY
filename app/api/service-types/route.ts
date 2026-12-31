import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasAnyResourceActionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { badRequest, forbidden, jsonSuccess } from "@/lib/server/responses"
import { createServiceType, isServiceTypeHidden, listServiceTypes } from "@/lib/server/service-types"
import { WORKSPACE_MODULES } from "@/lib/shared/workspace-modules"

const createSchema = z.object({
  name: z.string().trim().min(2).max(80),
})

const SERVICE_TYPE_READ_PERMISSIONS = [
  { resource: "settings", action: "view" },
  { resource: "contacts", action: "view" },
  { resource: "contacts", action: "create" },
  { resource: "contacts", action: "edit" },
  { resource: "deals", action: "view" },
  { resource: "deals", action: "create" },
  { resource: "deals", action: "edit" },
  { resource: "leads", action: "view" },
  { resource: "leads", action: "create" },
  { resource: "leads", action: "edit" },
  { resource: "universities", action: "view" },
] as const

export const GET = withAuth(async (_req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasAnyResourceActionForAuth(auth, SERVICE_TYPE_READ_PERMISSIONS))) {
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
    return badRequest(
      "Xizmat yo'nalishi nomi 2 tadan 80 tagacha belgidan iborat bo'lishi kerak",
      parsed.error.flatten().fieldErrors as Record<string, string[]>
    )
  }

  try {
    const result = await createServiceType(auth.workspace.id, parsed.data.name)
    if (await isServiceTypeHidden(auth.workspace.id, result.serviceType.key)) {
      return badRequest(
        `"${result.serviceType.name}" yo'nalishi "${WORKSPACE_MODULES.education.label}" moduliga tegishli. Modul yoqilsa, u ro'yxatda chiqadi.`
      )
    }
    return jsonSuccess({ serviceType: result.serviceType }, result.created ? 201 : 200)
  } catch (error) {
    if (error instanceof Error && error.message === "invalid_service_type_name") {
      return badRequest("Xizmat yo'nalishi nomida kamida bitta harf yoki raqam bo'lishi kerak")
    }
    throw error
  }
})
