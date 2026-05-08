import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAppUrlBase } from "@/lib/server/app-url"
import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { requireRole } from "@/lib/server/tenant"
import { validateCsrfToken } from "@/lib/server/csrf"
import { Role } from "@/lib/shared/workspace-role"

const updateSchema = z.object({
  name: z.string().min(1).optional(),
  pipelineId: z.string().min(1).optional(),
  stageId: z.string().min(1).optional(),
  fieldsJson: z.array(z.object({
    key: z.string(),
    label: z.string(),
    type: z.enum(["text", "email", "phone", "textarea"]),
    required: z.boolean().optional(),
  })).optional(),
  enabled: z.boolean().optional(),
})

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!(await hasPermissionForAuth(auth, "workspace:manage"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const { id } = await params

  const webform = await prisma.webform.findFirst({
    where: { id, workspaceId: auth.workspace.id, deletedAt: null },
    include: { pipeline: true, stage: true, _count: { select: { submissions: true } } },
  })

  if (!webform) {
    return NextResponse.json({ error: "Webform not found" }, { status: 404 })
  }

  const webhookUrl = generateWebhookUrl(req, webform.id)

  return NextResponse.json({ webform, webhookUrl })
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!(await hasPermissionForAuth(auth, "workspace:manage"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

    const { id } = await params
  
    const existing = await prisma.webform.findFirst({
      where: { id, workspaceId: auth.workspace.id, deletedAt: null },
    })
    if (!existing) {
      return NextResponse.json({ error: "Webform not found" }, { status: 404 })
    }
  
    const parsed = updateSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
    }
  
    const { pipelineId, stageId, ...rest } = parsed.data
  
    if (pipelineId) {
      const pipeline = await prisma.pipeline.findFirst({
        where: { id: pipelineId, workspaceId: auth.workspace.id, deletedAt: null },
      })
      if (!pipeline) {
        return NextResponse.json({ error: "Pipeline not found" }, { status: 404 })
      }
    }
  
    if (stageId) {
      const targetPipelineId = pipelineId || existing.pipelineId
      const stage = await prisma.stage.findFirst({
        where: { id: stageId, pipelineId: targetPipelineId, workspaceId: auth.workspace.id, deletedAt: null },
      })
      if (!stage) {
        return NextResponse.json({ error: "Stage not found" }, { status: 404 })
      }
    }
  
    const webform = await prisma.webform.update({
      where: { id },
      data: {
        ...rest,
        ...(pipelineId !== undefined ? { pipelineId } : {}),
        ...(stageId !== undefined ? { stageId } : {}),
      },
      include: { pipeline: true, stage: true },
    })
  
    return NextResponse.json({ webform })
  }
  
  export async function DELETE(
    req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
  ) {
    const auth = await getAuth(req)
    if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    try {
      requireRole(auth, Role.admin)
    } catch {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }
    const csrf = await validateCsrfToken(req)
    if (!csrf.valid) {
      return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
    }
  
    const { id } = await params
  
    const existing = await prisma.webform.findFirst({
      where: { id, workspaceId: auth.workspace.id, deletedAt: null },
    })
    if (!existing) {
      return NextResponse.json({ error: "Webform not found" }, { status: 404 })
    }
  
    await prisma.webform.update({
      where: { id },
      data: { deletedAt: new Date() }
    })
  
    return NextResponse.json({ success: true })
  }

function generateWebhookUrl(req: NextRequest, webformId: string): string {
  const appUrl = getAppUrlBase() || req.nextUrl.origin
  return `${appUrl}/api/public/webforms/${webformId}/webhook`
}
