import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/server/db"
import { getAuth } from "@/lib/server/auth"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
const MAX_BULK_ITEMS = 100

const bulkActionSchema = z.object({
  ids: z.array(z.string()).min(1).max(MAX_BULK_ITEMS),
  done: z.boolean().optional(),
})

export async function PATCH(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "tasks", "edit"))) {
    return NextResponse.json({ error: "Missing permission: tasks:edit" }, { status: 403 })
  }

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
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "tasks", "delete"))) {
    return NextResponse.json({ error: "Missing permission: tasks:delete" }, { status: 403 })
  }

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
