import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { recordAuditLog } from "@/lib/server/audit-logger"

const createSchema = z.object({
  name: z.string().min(1),
  pipelineId: z.string().min(1),
  stageId: z.string().min(1),
  fieldsJson: z.array(z.object({
    key: z.string(),
    label: z.string(),
    type: z.enum(["text", "email", "phone", "textarea"]),
    required: z.boolean().optional(),
  })).default([
    { key: "name", label: "Name", type: "text", required: true },
    { key: "email", label: "Email", type: "email", required: true },
    { key: "phone", label: "Phone", type: "phone", required: false },
    { key: "message", label: "Message", type: "textarea", required: false },
  ]),
  enabled: z.boolean().optional().default(true),
})

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasPermissionForAuth(auth, "workspace:manage"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const webforms = await auth.db.webform.findMany({
    where: { workspaceId: auth.workspace.id, deletedAt: null },
    include: { pipeline: true, stage: true, _count: { select: { submissions: true } } },
    orderBy: { createdAt: "desc" },
  })

  return NextResponse.json({ webforms })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasPermissionForAuth(auth, "workspace:manage"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const { pipelineId, stageId, name, fieldsJson, enabled } = parsed.data

  const pipeline = await auth.db.pipeline.findFirst({
    where: { id: pipelineId, workspaceId: auth.workspace.id },
  })
  if (!pipeline) {
    return NextResponse.json({ error: "Pipeline not found" }, { status: 404 })
  }

  const stage = await auth.db.stage.findFirst({
    where: { id: stageId, pipelineId, workspaceId: auth.workspace.id },
  })
  if (!stage) {
    return NextResponse.json({ error: "Stage not found" }, { status: 404 })
  }

  const webform = await auth.db.webform.create({
    data: {
      workspaceId: auth.workspace.id,
      pipelineId,
      stageId,
      name,
      fieldsJson,
      enabled,
    },
    include: { pipeline: true, stage: true },
  })

  await recordAuditLog({
    workspaceId: auth.workspace.id,
    userId: auth.user.id,
    action: "webform.create",
    entityType: "webform",
    entityId: webform.id,
    payload: { name, pipelineId, stageId },
    req,
  })

  return NextResponse.json({ webform }, { status: 201 })
})
