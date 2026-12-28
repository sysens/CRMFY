import { TimelineEntityType } from "@/lib/shared/prisma-enums"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { emitEvent, recordTimelineEvent } from "@/lib/server/events"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { isTaskParticipant, taskService } from "@/lib/server/services/task/task.service"
import { validateCsrfToken } from "@/lib/server/csrf"

const completeSchema = z.object({
  done: z.boolean().optional(),
})

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Avtorizatsiya talab qilinadi" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Ruxsat berilmagan" }, { status: 403 })
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) return NextResponse.json({ error: "CSRF token noto'g'ri" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "tasks", "edit"))) {
    return NextResponse.json({ error: "Sizda vazifalarni tahrirlash huquqi yo'q" }, { status: 403 })
  }

  const { id } = await params
  const parsed = completeSchema.safeParse(await req.json().catch(() => ({})))
  if (!parsed.success) {
    return NextResponse.json({ error: "So'rov ma'lumotlari noto'g'ri", issues: parsed.error.flatten() }, { status: 400 })
  }

  const workspaceId = auth.workspace!.id
  const existingTask = await taskService.findById(id, workspaceId)
  if (!existingTask) return NextResponse.json({ error: "Vazifa topilmadi" }, { status: 404 })
  const canEditAllTasks = await hasPermissionForAuth(auth, "tasks:edit_all")
  // Mas'ul yoki ijrochi o'ziga biriktirilgan vazifani bajarilgan deb belgilay oladi
  if (!canEditAllTasks && !isTaskParticipant(existingTask, auth.user.id)) {
    return NextResponse.json({ error: "Ushbu vazifani tahrirlash huquqi yo'q" }, { status: 403 })
  }

  const done = parsed.data.done ?? true
  if (existingTask.isDone === done) {
    return NextResponse.json({ task: existingTask })
  }

  const task = await taskService.complete(id, workspaceId, done)

  await createAuditLog({
    action: AuditAction.UPDATE,
    entityType: "task",
    entityId: id,
    userId: auth.user.id,
    workspaceId,
    payload: { action: done ? "complete" : "reopen", title: existingTask.title }
  })

  await recordTimelineEvent({
    workspaceId,
    entityType: TimelineEntityType.task,
    entityId: id,
    type: done ? "task.completed" : "task.reopened",
    payload: { done, title: existingTask.title },
  })

  await emitEvent({
    name: "task.status_changed",
    workspaceId,
    entityType: TimelineEntityType.task,
    entityId: id,
    payload: {
      taskId: id,
      dealId: existingTask.dealId,
      contactId: existingTask.contactId,
      status: done ? "completed" : "reopened",
      isDone: done,
      title: existingTask.title,
      taskType: existingTask.type,
      ownerId: existingTask.ownerId,
    },
  })

  if (existingTask.contactId) {
    await recordTimelineEvent({
      workspaceId,
      entityType: TimelineEntityType.contact,
      entityId: existingTask.contactId,
      type: done ? "task.completed" : "task.reopened",
      payload: { taskId: id, taskTitle: existingTask.title, done },
    })
  }

  if (existingTask.dealId) {
    await recordTimelineEvent({
      workspaceId,
      entityType: TimelineEntityType.deal,
      entityId: existingTask.dealId,
      type: done ? "task.completed" : "task.reopened",
      payload: { taskId: id, taskTitle: existingTask.title, done },
    })
  }

  return NextResponse.json({ task })
}
