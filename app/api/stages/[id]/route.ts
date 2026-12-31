import { StageType } from "@/lib/shared/prisma-enums"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { stageService } from "@/lib/server/services"
import { validateCsrfToken } from "@/lib/server/csrf"
import {
  APPLICATION_STAGES_LOCKED_MESSAGE,
  LastOpenStageError,
  StageDeletionBlockedError,
  StageNameTakenError,
} from "@/lib/server/services/stage/stage.service"
import { ensureStageScope } from "@/lib/server/pipeline-scope"

const updateSchema = z.object({
  name: z.string().trim().min(1).optional(),
  color: z.string().min(1).optional(),
  order: z.number().int().optional(),
  stageType: z.enum(["normal", "won", "lost"]).optional(),
})

async function hasStageActionPermission(
  auth: NonNullable<Awaited<ReturnType<typeof getAuth>>>,
  action: "edit" | "delete"
) {
  if (await hasResourceActionForAuth(auth, "deal_stages", action)) return true
  return hasResourceActionForAuth(auth, "stages", action)
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasStageActionPermission(auth, "edit"))) {
    return NextResponse.json({ error: "Missing permission: deal_stages:edit" }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const parsed = updateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const existing = await stageService.getById(id, auth.workspace.id)
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 })

  // Org-scope: boshqa bo'lim voronkasining bosqichini tahrirlab bo'lmaydi
  const scopedStage = await ensureStageScope(auth, auth.workspace.id, id)
  if (scopedStage.failure) {
    return NextResponse.json({ error: scopedStage.failure.error }, { status: scopedStage.failure.status })
  }

  if (
    parsed.data.order !== undefined &&
    parsed.data.order !== existing.order &&
    existing.pipeline.entityType === "applications"
  ) {
    return NextResponse.json({ error: APPLICATION_STAGES_LOCKED_MESSAGE, code: "STAGES_LOCKED" }, { status: 409 })
  }

  let updated: Awaited<ReturnType<typeof stageService.update>>
  try {
    updated = await stageService.update(id, auth.workspace.id, {
      ...parsed.data,
      stageType: parsed.data.stageType as StageType | undefined,
    })
  } catch (error) {
    if (error instanceof LastOpenStageError || error instanceof StageNameTakenError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: 409 })
    }
    throw error
  }

  await createAuditLog({
    action: AuditAction.UPDATE,
    entityType: "stage",
    entityId: updated.id,
    userId: auth.user.id,
    workspaceId: auth.workspace.id,
    payload: { 
      old: { name: existing.name, color: existing.color, order: existing.order }, 
      new: { name: updated.name, color: updated.color, order: updated.order } 
    }
  })

  return NextResponse.json({ stage: updated })
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasStageActionPermission(auth, "delete"))) {
    return NextResponse.json({ error: "Missing permission: deal_stages:delete" }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const stage = await stageService.getById(id, auth.workspace.id)
  if (!stage) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const scopedStage = await ensureStageScope(auth, auth.workspace.id, id)
  if (scopedStage.failure) {
    return NextResponse.json({ error: scopedStage.failure.error }, { status: scopedStage.failure.status })
  }

  try {
    const deletion = await stageService.delete(id, auth.workspace.id)

    await createAuditLog({
      action: AuditAction.DELETE,
      entityType: "stage",
      entityId: stage.id,
      userId: auth.user.id,
      workspaceId: auth.workspace.id,
      payload: {
        name: stage.name,
        pipelineId: deletion.pipelineId,
        fallbackStageId: deletion.fallbackStageId,
        movedLeadsCount: deletion.movedLeadsCount,
      }
    })

    return NextResponse.json({
      ok: true,
      movedLeadsCount: deletion.movedLeadsCount,
      fallbackStageId: deletion.fallbackStageId,
    })
  } catch (error) {
    if (error instanceof StageDeletionBlockedError) {
      return NextResponse.json(
        {
          error: error.message,
          code: error.code,
        },
        { status: 409 }
      )
    }

    throw error
  }
}
