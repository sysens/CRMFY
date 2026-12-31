import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { badRequest, forbidden, jsonSuccess } from "@/lib/server/responses"
import { pipelineService } from "@/lib/server/services"
import { canAccessPipelineScope } from "@/lib/server/pipeline-scope"
import {
  PIPELINE_ENTITY_TYPES,
  PIPELINE_NAME_MAX_LENGTH,
  PIPELINE_NAME_TOO_LONG_MESSAGE,
} from "@/lib/server/services/pipeline/pipeline.types"

const createSchema = z.object({
  name: z.string().trim().min(1),
  departmentId: z.string().trim().min(1).nullable().optional(),
  orgUnitId: z.string().trim().min(1).nullable().optional(),
  // Berilmasa — nomidan bir marta aniqlanadi va saqlanadi (keyin taxmin qilinmaydi)
  entityType: z.enum(PIPELINE_ENTITY_TYPES).optional(),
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

  const visiblePipelines =
    auth.user.isAdmin || auth.member.role === "admin"
      ? pipelines
      : (await Promise.all(
          pipelines.map(async (pipeline) => {
            const isVisible = await canAccessPipelineScope(auth, auth.workspace.id, {
              departmentId: pipeline.departmentId ?? null,
              orgUnitId: pipeline.orgUnitId ?? null,
            })
            return isVisible ? pipeline : null
          })
        )).filter((pipeline): pipeline is (typeof pipelines)[number] => pipeline !== null)

  // Voronka maqsadi endi saqlangan Pipeline.entityType bo'yicha (nom kalit so'zlari bo'yicha emas)
  const purpose = z.enum(PIPELINE_ENTITY_TYPES).nullable().catch(null).parse(req.nextUrl.searchParams.get("purpose"))
  const scopedPipelines = purpose
    ? visiblePipelines.filter((pipeline) => (pipeline.entityType ?? "deals") === purpose)
    : visiblePipelines

  return jsonSuccess({ pipelines: scopedPipelines })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "pipelines", "create"))) {
    return forbidden("Missing permission: pipelines:create")
  }

  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten().fieldErrors)
  }

  if (parsed.data.name.length > PIPELINE_NAME_MAX_LENGTH) {
    return badRequest(PIPELINE_NAME_TOO_LONG_MESSAGE)
  }

  if (parsed.data.departmentId) {
    const departmentExists = await pipelineService.departmentExists(auth.workspace.id, parsed.data.departmentId)
    if (!departmentExists) {
      return badRequest("Bo'lim topilmadi")
    }
  }

  if (parsed.data.orgUnitId) {
    const orgUnitExists = await pipelineService.orgUnitExists(auth.workspace.id, parsed.data.orgUnitId)
    if (!orgUnitExists) {
      return badRequest("Org unit topilmadi")
    }
  }

  const targetScope = { orgUnitId: parsed.data.orgUnitId ?? null, departmentId: parsed.data.departmentId ?? null }
  if (!(await canAccessPipelineScope(auth, auth.workspace.id, targetScope))) {
    return forbidden("Bu bo'lim uchun voronka yaratishga ruxsatingiz yo'q")
  }

  const pipeline = await pipelineService.create(
    {
      workspaceId: auth.workspace.id,
      name: parsed.data.name,
      departmentId: parsed.data.departmentId ?? null,
      orgUnitId: parsed.data.orgUnitId ?? null,
      entityType: parsed.data.entityType,
    },
    { creatorId: auth.user.id, creatorName: auth.user.name, workspaceName: auth.workspace.name }
  )

  await createAuditLog({
    action: AuditAction.CREATE,
    entityType: "pipeline",
    entityId: pipeline.id,
    userId: auth.user.id,
    workspaceId: auth.workspace.id,
    payload: {
      name: pipeline.name,
      departmentId: pipeline.departmentId,
      orgUnitId: pipeline.orgUnitId,
      entityType: pipeline.entityType,
    }
  })

  return jsonSuccess({ pipeline })
})
