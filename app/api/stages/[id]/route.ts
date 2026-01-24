import { Prisma, Role, StageType } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { requireRole } from "@/lib/server/tenant"
import { invalidateCache } from "@/lib/server/cache"

import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"

const updateSchema = z.object({
  name: z.string().min(1).optional(),
  color: z.string().min(1).optional(),
  order: z.number().int().optional(),
  stageType: z.enum(["normal", "won", "lost"]).optional(),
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

  const stage = await prisma.stage.findFirst({
    where: { id: id, workspaceId: auth.workspace!.id, deletedAt: null },
  })
  if (!stage) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const data: Prisma.StageUpdateInput = {}
  if (parsed.data.name !== undefined) data.name = parsed.data.name
  if (parsed.data.color !== undefined) data.color = parsed.data.color
  if (parsed.data.order !== undefined) data.order = parsed.data.order
  if (parsed.data.stageType !== undefined) data.stageType = parsed.data.stageType as StageType

  const updated = await prisma.stage.update({ where: { id: stage.id }, data })

  await invalidateCache(`pipelines:${auth.workspace!.id}`)

  await createAuditLog({
    action: AuditAction.UPDATE,
    entityType: "stage",
    entityId: updated.id,
    userId: auth.user.id,
    workspaceId: auth.workspace!.id,
    payload: { 
      old: { name: stage.name, color: stage.color, order: stage.order }, 
      new: { name: updated.name, color: updated.color, order: updated.order } 
    }
  })

  return NextResponse.json({ stage: updated })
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

  const stage = await prisma.stage.findFirst({
    where: { id: id, workspaceId: auth.workspace!.id, deletedAt: null },
  })
  if (!stage) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const now = new Date()
  await prisma.$transaction([
    prisma.stage.update({
      where: { id: stage.id },
      data: { deletedAt: now }
    }),
    prisma.deal.updateMany({
      where: { stageId: stage.id, deletedAt: null },
    data: { deletedAt: now }
      })
    ])

    await invalidateCache(`pipelines:${auth.workspace!.id}`)

    await createAuditLog({
    action: AuditAction.DELETE,
    entityType: "stage",
    entityId: stage.id,
    userId: auth.user.id,
    workspaceId: auth.workspace!.id,
    payload: { name: stage.name }
  })

  return NextResponse.json({ ok: true })
}