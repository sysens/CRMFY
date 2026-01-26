import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/server/db"
import { getAuth } from "@/lib/server/auth"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { checkApiRateLimit, getIP } from "@/lib/server/rate-limit"

const MAX_BULK_ITEMS = 100

const bulkActionSchema = z.object({
  ids: z.array(z.string()).min(1).max(MAX_BULK_ITEMS),
  done: z.boolean().optional(),
})

export async function PATCH(req: NextRequest) {
  const ip = getIP(req)
  const rateLimitResult = await checkApiRateLimit(`bulk:${ip}`)
  if (!rateLimitResult.allowed) {
    return NextResponse.json(
      { error: "Too many requests", retryAfter: rateLimitResult.retryAfter },
      { status: 429, headers: { 'Retry-After': String(rateLimitResult.retryAfter || 60) } }
    )
  }

  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const parsed = bulkActionSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const { ids, done } = parsed.data
  const workspaceId = auth.workspace.id

  if (done !== undefined) {
    const result = await prisma.task.updateMany({
      where: {
        id: { in: ids },
        workspaceId,
      },
      data: { isDone: done },
    })

    await createAuditLog({
      action: AuditAction.UPDATE,
      entityType: "task",
      entityId: "bulk",
      payload: { ids, done },
      userId: auth.user.id,
      workspaceId,
    })

    return NextResponse.json({ count: result.count })
  }

  return NextResponse.json({ error: "No action provided" }, { status: 400 })
}

export async function DELETE(req: NextRequest) {
  const ip = getIP(req)
  const rateLimitResult = await checkApiRateLimit(`bulk:${ip}`)
  if (!rateLimitResult.allowed) {
    return NextResponse.json(
      { error: "Too many requests", retryAfter: rateLimitResult.retryAfter },
      { status: 429, headers: { 'Retry-After': String(rateLimitResult.retryAfter || 60) } }
    )
  }

  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const parsed = bulkActionSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const { ids } = parsed.data
  const workspaceId = auth.workspace.id

  const result = await prisma.task.updateMany({
    where: {
      id: { in: ids },
      workspaceId,
    },
    data: { deletedAt: new Date() },
  })

  await createAuditLog({
    action: AuditAction.DELETE,
    entityType: "task",
    entityId: "bulk",
    payload: { ids },
    userId: auth.user.id,
    workspaceId,
  })

  return NextResponse.json({ count: result.count })
}
