import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { pipelineService } from "@/lib/server/services"
import { validateCsrfToken } from "@/lib/server/csrf"
import { ensurePipelineScope } from "@/lib/server/pipeline-scope"

const updateSchema = z.object({
  name: z.string().min(1).optional(),
  departmentId: z.string().min(1).nullable().optional(),
  orgUnitId: z.string().min(1).nullable().optional(),
})

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "pipelines", "edit"))) {
    return NextResponse.json({ error: "Missing permission: pipelines:edit" }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const parsed = updateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const existing = await pipelineService.getById(id, auth.workspace.id)
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const scopedPipeline = await ensurePipelineScope(auth, auth.workspace.id, id)
  if (scopedPipeline.failure) {
    return NextResponse.json({ error: scopedPipeline.failure.error }, { status: scopedPipeline.failure.status })
  }

  if (parsed.data.departmentId) {
    const departmentExists = await pipelineService.departmentExists(auth.workspace.id, parsed.data.departmentId)
    if (!departmentExists) {
      return NextResponse.json({ error: "Bo'lim topilmadi" }, { status: 400 })
    }
  }

  if (parsed.data.orgUnitId) {
    const orgUnitExists = await pipelineService.orgUnitExists(auth.workspace.id, parsed.data.orgUnitId)
    if (!orgUnitExists) {
      return NextResponse.json({ error: "Org unit topilmadi" }, { status: 400 })
    }
  }

  const updated = await pipelineService.update(id, auth.workspace.id, parsed.data)

  await createAuditLog({
    action: AuditAction.UPDATE,
    entityType: "pipeline",
    entityId: updated.id,
    userId: auth.user.id,
    workspaceId: auth.workspace.id,
    payload: {
      old: {
        name: existing.name,
        departmentId: existing.departmentId ?? null,
        orgUnitId: existing.orgUnitId ?? null,
      },
      new: {
        name: updated.name,
        departmentId: updated.departmentId ?? null,
        orgUnitId: updated.orgUnitId ?? null,
      },
    }
  })

  return NextResponse.json({ pipeline: updated })
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "pipelines", "view"))) {
    return NextResponse.json({ error: "Missing permission: pipelines:view" }, { status: 403 })
  }

  const pipeline = await pipelineService.getById(id, auth.workspace.id)
  if (!pipeline) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const scopedPipeline = await ensurePipelineScope(auth, auth.workspace.id, id)
  if (scopedPipeline.failure) {
    return NextResponse.json({ error: scopedPipeline.failure.error }, { status: scopedPipeline.failure.status })
  }

  return NextResponse.json({ pipeline })
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "pipelines", "delete"))) {
    return NextResponse.json({ error: "Missing permission: pipelines:delete" }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const pipeline = await pipelineService.getById(id, auth.workspace.id)
  if (!pipeline) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const scopedPipeline = await ensurePipelineScope(auth, auth.workspace.id, id)
  if (scopedPipeline.failure) {
    return NextResponse.json({ error: scopedPipeline.failure.error }, { status: scopedPipeline.failure.status })
  }

  await pipelineService.delete(id, auth.workspace.id)

  await createAuditLog({
    action: AuditAction.DELETE,
    entityType: "pipeline",
    entityId: pipeline.id,
    userId: auth.user.id,
    workspaceId: auth.workspace.id,
    payload: { name: pipeline.name }
  })

  return NextResponse.json({ ok: true })
}
