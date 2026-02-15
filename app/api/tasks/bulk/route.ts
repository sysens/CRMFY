import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/server/db"
import { getAuth } from "@/lib/server/auth"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { validateCsrfToken } from "@/lib/server/csrf"
const MAX_BULK_ITEMS = 100

const bulkActionSchema = z.object({
  ids: z.array(z.string()).min(1).max(MAX_BULK_ITEMS),
  done: z.boolean().optional(),
})

export async function PATCH(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "tasks", "edit"))) {
    return NextResponse.json({ error: "Missing permission: tasks:edit" }, { status: 403 })
  }

  const parsed = bulkActionSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const uniqueIds = Array.from(new Set(parsed.data.ids.map((id) => id.trim()).filter((id) => id.length > 0)))
  if (uniqueIds.length === 0) {
    return NextResponse.json({ error: "ids is required" }, { status: 400 })
  }
  const { done } = parsed.data
  const workspaceId = auth.workspace.id
  const tasks = await prisma.task.findMany({
    where: { id: { in: uniqueIds }, workspaceId, deletedAt: null },
    select: { id: true, ownerId: true },
  })
  if (tasks.length !== uniqueIds.length) {
    return NextResponse.json({ error: "One or more tasks not found" }, { status: 404 })
  }
  const canEditAllTasks = await hasPermissionForAuth(auth, "tasks:edit_all")
  if (!canEditAllTasks) {
    const hasForeignTask = tasks.some((task) => task.ownerId !== auth.user.id)
    if (hasForeignTask) {
      return NextResponse.json({ error: "Forbidden: No access to one or more tasks" }, { status: 403 })
    }
  }

  if (done !== undefined) {
    const result = await prisma.task.updateMany({
      where: {
        id: { in: uniqueIds },
        workspaceId,
      },
      data: { isDone: done },
    })

    await createAuditLog({
      action: AuditAction.UPDATE,
      entityType: "task",
      entityId: "bulk",
      payload: { ids: uniqueIds, done },
      userId: auth.user.id,
      workspaceId,
    })

    return NextResponse.json({ count: result.count })
  }

  return NextResponse.json({ error: "No action provided" }, { status: 400 })
}

export async function DELETE(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "tasks", "delete"))) {
    return NextResponse.json({ error: "Missing permission: tasks:delete" }, { status: 403 })
  }

  const parsed = bulkActionSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const uniqueIds = Array.from(new Set(parsed.data.ids.map((id) => id.trim()).filter((id) => id.length > 0)))
  if (uniqueIds.length === 0) {
    return NextResponse.json({ error: "ids is required" }, { status: 400 })
  }
  const workspaceId = auth.workspace.id
  const tasks = await prisma.task.findMany({
    where: { id: { in: uniqueIds }, workspaceId, deletedAt: null },
    select: { id: true, ownerId: true },
  })
  if (tasks.length !== uniqueIds.length) {
    return NextResponse.json({ error: "One or more tasks not found" }, { status: 404 })
  }
  const canDeleteAllTasks = await hasPermissionForAuth(auth, "tasks:delete_all")
  if (!canDeleteAllTasks) {
    const hasForeignTask = tasks.some((task) => task.ownerId !== auth.user.id)
    if (hasForeignTask) {
      return NextResponse.json({ error: "Forbidden: No access to one or more tasks" }, { status: 403 })
    }
  }

  const result = await prisma.task.updateMany({
    where: {
      id: { in: uniqueIds },
      workspaceId,
    },
    data: { deletedAt: new Date() },
  })

  await createAuditLog({
    action: AuditAction.DELETE,
    entityType: "task",
    entityId: "bulk",
    payload: { ids: uniqueIds },
    userId: auth.user.id,
    workspaceId,
  })

  return NextResponse.json({ count: result.count })
}
