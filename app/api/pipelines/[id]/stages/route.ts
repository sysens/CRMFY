import { StageType } from "@/lib/shared/prisma-enums"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { getAuth } from "@/lib/server/auth"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { invalidateCache } from "@/lib/server/cache"
import { validateCsrfToken } from "@/lib/server/csrf"
import { pipelineService, stageService } from "@/lib/server/services"
import { ensurePipelineScope } from "@/lib/server/pipeline-scope"
import { ensureLeadPipelineStages } from "@/lib/server/lead-stages"
import { APPLICATION_STAGES_LOCKED_MESSAGE, StageNameTakenError } from "@/lib/server/services/stage/stage.service"

const createSchema = z.object({
  name: z.string().trim().min(1),
  color: z.string().min(1),
  order: z.number().int().optional(),
  stageType: z.enum(["normal", "won", "lost"]).optional(),
})

async function hasStageActionPermission(
  auth: NonNullable<Awaited<ReturnType<typeof getAuth>>>,
  action: "view" | "create"
) {
  if (await hasResourceActionForAuth(auth, "deal_stages", action)) return true
  if (await hasResourceActionForAuth(auth, "stages", action)) return true
  if (action === "view") {
    const canViewDeals = await hasResourceActionForAuth(auth, "deals", "view")
    if (canViewDeals) return true
    return hasResourceActionForAuth(auth, "deals", "create")
  }
  return false
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasStageActionPermission(auth, "view"))) {
    return NextResponse.json({ error: "Missing permission: deal_stages:view" }, { status: 403 })
  }

  const scopedPipeline = await ensurePipelineScope(auth, auth.workspace.id, id)
  if (scopedPipeline.failure) {
    return NextResponse.json({ error: scopedPipeline.failure.error }, { status: scopedPipeline.failure.status })
  }

  const pipeline = await pipelineService.getById(id, auth.workspace.id)
  if (!pipeline) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const stages = await pipelineService.getStages(pipeline.id, auth.workspace.id)

  return NextResponse.json({ pipeline, stages })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasStageActionPermission(auth, "create"))) {
    return NextResponse.json({ error: "Missing permission: deal_stages:create" }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const scopedPipeline = await ensurePipelineScope(auth, auth.workspace.id, id)
  if (scopedPipeline.failure) {
    return NextResponse.json({ error: scopedPipeline.failure.error }, { status: scopedPipeline.failure.status })
  }

  const pipeline = await pipelineService.getById(id, auth.workspace.id)
  if (!pipeline) return NextResponse.json({ error: "Not found" }, { status: 404 })

  if (pipeline.entityType === "applications") {
    return NextResponse.json({ error: APPLICATION_STAGES_LOCKED_MESSAGE, code: "STAGES_LOCKED" }, { status: 409 })
  }
  if (pipeline.entityType === "leads") {
    await ensureLeadPipelineStages(auth.workspace.id, pipeline.id, auth.user.id)
  }

  try {
    await stageService.assertNameIsFree(auth.workspace.id, pipeline.id, parsed.data.name)
  } catch (error) {
    if (error instanceof StageNameTakenError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: 409 })
    }
    throw error
  }

  const nextOrder =
    parsed.data.order ??
    await pipelineService.getNextStageOrder(auth.workspace.id, pipeline.id)

  // Tartibi ko'rsatilmagan jarayon bosqichi yutilgan/yo'qotilgan bosqichlardan oldin turadi
  const closingIndex =
    parsed.data.order === undefined && (parsed.data.stageType ?? "normal") === "normal"
      ? (await pipelineService.getStages(pipeline.id, auth.workspace.id)).findIndex((item) => item.stageType !== "normal")
      : -1

  const created = await pipelineService.createStage({
    workspaceId: auth.workspace.id,
    pipelineId: pipeline.id,
    creatorId: auth.user.id,
    workspaceName: auth.workspace.name,
    pipelineName: pipeline.name,
    creatorName: auth.user.name,
    name: parsed.data.name,
    color: parsed.data.color,
    order: nextOrder,
    stageType: (parsed.data.stageType as StageType) || "normal",
  })
  const stage =
    closingIndex === -1
      ? created
      : await stageService.update(created.id, auth.workspace.id, { order: closingIndex + 1 })

    await createAuditLog({
      action: AuditAction.CREATE,
      entityType: "stage",
      entityId: created.id,
      payload: { name: parsed.data.name, pipelineId: pipeline.id },
      userId: auth.user.id,
      workspaceId: auth.workspace.id,
      req,
    })

    await invalidateCache(`pipelines:${auth.workspace.id}`)

    return NextResponse.json({ stage })
}
