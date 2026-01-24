import { Prisma, Role } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { requireRole } from "@/lib/server/tenant"

import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"

const updateSchema = z.object({
  name: z.string().min(1).optional(),
})

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  try {
    requireRole(auth, Role.admin)
  } catch {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const parsed = updateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const pipeline = await prisma.pipeline.findFirst({
    where: { id: id, workspaceId: auth.workspace.id, deletedAt: null },
  })
  if (!pipeline) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const data: Prisma.PipelineUpdateInput = {}
  if (parsed.data.name !== undefined) data.name = parsed.data.name

  const updated = await prisma.pipeline.update({ where: { id: pipeline.id }, data })

  await createAuditLog({
    action: AuditAction.UPDATE,
    entityType: "pipeline",
    entityId: updated.id,
    userId: auth.user.id,
    workspaceId: auth.workspace.id,
    payload: { old: { name: pipeline.name }, new: { name: updated.name } }
  })

  return NextResponse.json({ pipeline: updated })
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const pipeline = await prisma.pipeline.findFirst({
    where: { id: id, workspaceId: auth.workspace.id, deletedAt: null },
    include: { stages: { where: { deletedAt: null }, orderBy: { order: "asc" } } },
  })
  if (!pipeline) return NextResponse.json({ error: "Not found" }, { status: 404 })

  return NextResponse.json({ pipeline })
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  try {
    requireRole(auth, Role.admin)
  } catch {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const pipeline = await prisma.pipeline.findFirst({
    where: { id: id, workspaceId: auth.workspace.id, deletedAt: null },
  })
  if (!pipeline) return NextResponse.json({ error: "Not found" }, { status: 404 })

  await prisma.pipeline.update({
    where: { id: pipeline.id },
    data: { deletedAt: new Date() }
  })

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