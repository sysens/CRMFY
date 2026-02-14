import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { badRequest, forbidden, jsonSuccess } from "@/lib/server/responses"
import { pipelineService } from "@/lib/server/services"

const createSchema = z.object({
  name: z.string().trim().min(1),
})

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "pipelines", "view"))) {
    return forbidden("Missing permission: pipelines:view")
  }

  const pipelines = await pipelineService.listWithDefault(
    auth.workspace.id,
    auth.user.id,
    auth.user.name,
    auth.workspace.name
  )

  return jsonSuccess({ pipelines })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "pipelines", "create"))) {
    return forbidden("Missing permission: pipelines:create")
  }

  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
  }

  const pipeline = await pipelineService.create({
    workspaceId: auth.workspace.id,
    name: parsed.data.name,
  })

  await createAuditLog({
    action: AuditAction.CREATE,
    entityType: "pipeline",
    entityId: pipeline.id,
    userId: auth.user.id,
    workspaceId: auth.workspace.id,
    payload: { name: pipeline.name }
  })

  return jsonSuccess({ pipeline })
})
