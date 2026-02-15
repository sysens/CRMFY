import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { recordAuditLog } from "@/lib/server/audit-logger"
import { validateCsrfToken } from "@/lib/server/csrf"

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

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!(await hasPermissionForAuth(auth, "workspace:manage"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const webforms = await prisma.webform.findMany({
    where: { workspaceId: auth.workspace.id },
    include: { pipeline: true, stage: true, _count: { select: { submissions: true } } },
    orderBy: { createdAt: "desc" },
  })

  return NextResponse.json({ webforms })
}

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!(await hasPermissionForAuth(auth, "workspace:manage"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const { pipelineId, stageId, name, fieldsJson, enabled } = parsed.data

  const pipeline = await prisma.pipeline.findFirst({
    where: { id: pipelineId, workspaceId: auth.workspace.id },
  })
  if (!pipeline) {
    return NextResponse.json({ error: "Pipeline not found" }, { status: 404 })
  }

  const stage = await prisma.stage.findFirst({
    where: { id: stageId, pipelineId, workspaceId: auth.workspace.id },
  })
  if (!stage) {
    return NextResponse.json({ error: "Stage not found" }, { status: 404 })
  }

  const webform = await prisma.webform.create({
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
}
