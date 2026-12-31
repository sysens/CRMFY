import { TaskType, TimelineEntityType } from "@/lib/shared/prisma-enums"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { recordTimelineEvent } from "@/lib/server/events"
import {
  findTaskLinkError,
  taskDateTimeSchema,
  taskDescriptionSchema,
  taskInputErrorMessage,
  taskTitleSchema,
} from "@/lib/server/services/task/task-input"
import { isTaskParticipant, taskService } from "@/lib/server/services/task/task.service"
import { validateCsrfToken } from "@/lib/server/csrf"

const updateSchema = z.object({
  type: z.nativeEnum(TaskType).optional(),
  title: taskTitleSchema.nullable().optional(),
  description: taskDescriptionSchema.nullable().optional(),
  dueAt: taskDateTimeSchema.optional(),
  contactId: z.string().trim().nullable().optional(),
  dealId: z.string().trim().nullable().optional(),
  ownerId: z.string().trim().min(1).optional(),
  assigneeIds: z.array(z.string().trim().min(1)).max(100).optional(),
  reminderAt: taskDateTimeSchema.nullable().optional(),
})

function sameIdSet(a: string[], b: string[]): boolean {
  const left = new Set(a)
  const right = new Set(b)
  if (left.size !== right.size) return false
  for (const id of left) {
    if (!right.has(id)) return false
  }
  return true
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Avtorizatsiya talab qilinadi" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Ruxsat berilmagan" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "tasks", "view"))) {
    return NextResponse.json({ error: "Sizda vazifalarni ko'rish huquqi yo'q" }, { status: 403 })
  }

  const task = await taskService.findById(id, auth.workspace.id)
  if (!task) return NextResponse.json({ error: "Vazifa topilmadi" }, { status: 404 })
  const canViewAllTasks = await hasPermissionForAuth(auth, "tasks:view_all")
  if (!canViewAllTasks && !isTaskParticipant(task, auth.user.id)) {
    return NextResponse.json({ error: "Ushbu vazifani ko'rish huquqi yo'q" }, { status: 403 })
  }

  return NextResponse.json({ task })
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Avtorizatsiya talab qilinadi" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Ruxsat berilmagan" }, { status: 403 })
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) return NextResponse.json({ error: "CSRF token noto'g'ri" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "tasks", "edit"))) {
    return NextResponse.json({ error: "Sizda vazifalarni tahrirlash huquqi yo'q" }, { status: 403 })
  }

  const parsed = updateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: taskInputErrorMessage(parsed.error) }, { status: 400 })
  }

  const workspaceId = auth.workspace.id
  const existingTask = await taskService.findById(id, workspaceId)
  if (!existingTask) return NextResponse.json({ error: "Vazifa topilmadi" }, { status: 404 })
  const canEditAllTasks = await hasPermissionForAuth(auth, "tasks:edit_all")
  // tasks:edit_all bo'lmasa: mas'ul (owner) yoki ijrochi (assignee) tahrirlay oladi
  if (!canEditAllTasks && !isTaskParticipant(existingTask, auth.user.id)) {
    return NextResponse.json({ error: "Ushbu vazifani tahrirlash huquqi yo'q" }, { status: 403 })
  }
  const canManageParticipants = canEditAllTasks || existingTask.ownerId === auth.user.id

  const body = parsed.data
  const existingAssigneeIds = (existingTask.assignees ?? []).map((assignee) => assignee.id)
  // O'zgarmagan qiymatlar e'tiborsiz qoldiriladi (ijrochi ularni qayta yuborsa ham xato bo'lmasin)
  const ownerIdChange =
    body.ownerId !== undefined && body.ownerId !== existingTask.ownerId ? body.ownerId : undefined
  const assigneeIdsChange =
    body.assigneeIds !== undefined && !sameIdSet(body.assigneeIds, existingAssigneeIds)
      ? Array.from(new Set(body.assigneeIds))
      : undefined

  if ((ownerIdChange !== undefined || assigneeIdsChange !== undefined) && !canManageParticipants) {
    return NextResponse.json(
      { error: "Mas'ul va ijrochilarni faqat vazifa mas'uli o'zgartira oladi" },
      { status: 403 }
    )
  }
  if (ownerIdChange !== undefined) {
    if (!canEditAllTasks && ownerIdChange !== auth.user.id) {
      return NextResponse.json({ error: "Siz vazifani boshqa xodimga o'tkaza olmaysiz" }, { status: 403 })
    }
    const owner = await taskService.validateOwner(ownerIdChange, workspaceId)
    if (!owner) return NextResponse.json({ error: "Mas'ul xodim workspace'da topilmadi" }, { status: 400 })
  }
  if (assigneeIdsChange?.length) {
    const assigneesValid = await taskService.validateAssignees(workspaceId, assigneeIdsChange)
    if (!assigneesValid) {
      return NextResponse.json({ error: "Bitta yoki bir nechta ijrochi workspace'da topilmadi" }, { status: 400 })
    }
  }
  // Ijrochi o'ziga ko'rinmaydigan bitimga bog'langan vazifani ham saqlay oladi: faqat yangi bog'lanish tekshiriladi
  const linkError = await findTaskLinkError(auth, workspaceId, {
    contactId: body.contactId !== existingTask.contactId ? body.contactId : undefined,
    dealId: body.dealId !== existingTask.dealId ? body.dealId : undefined,
  })
  if (linkError) return NextResponse.json({ error: linkError }, { status: 404 })
  if (body.reminderAt && new Date(body.reminderAt) >= new Date(body.dueAt ?? existingTask.dueAt)) {
    return NextResponse.json({ error: "Eslatma vaqti vazifa muddatidan oldin bo'lishi kerak" }, { status: 400 })
  }

  const task = await taskService.update(
    id,
    workspaceId,
    {
      type: body.type,
      title: body.title ?? undefined,
      description: body.description === undefined ? undefined : body.description || null,
      dueAt: body.dueAt ? new Date(body.dueAt) : undefined,
      contactId: body.contactId,
      dealId: body.dealId,
      ownerId: ownerIdChange,
      assigneeIds: assigneeIdsChange,
      reminderAt: body.reminderAt ? new Date(body.reminderAt) : (body.reminderAt === null ? null : undefined),
    },
    { reminderAt: existingTask.reminderAt, dueAt: existingTask.dueAt }
  )

  // Yangi biriktirilgan mas'ul/ijrochilarga bildirishnoma
  if (task && (ownerIdChange !== undefined || assigneeIdsChange !== undefined)) {
    const previousParticipants = new Set([existingTask.ownerId, ...existingAssigneeIds])
    const newParticipantIds = [task.ownerId, ...(task.assignees ?? []).map((assignee) => assignee.id)].filter(
      (userId) => !previousParticipants.has(userId) && userId !== auth.user.id
    )
    await taskService.notifyTaskAssignment({
      workspaceId,
      taskId: task.id,
      title: task.title || "Vazifa",
      userIds: newParticipantIds,
    })
  }

  await createAuditLog({
    action: AuditAction.UPDATE,
    entityType: "task",
    entityId: id,
    payload: body,
    userId: auth.user.id,
    workspaceId,
  })

  await recordTimelineEvent({
    workspaceId,
    entityType: TimelineEntityType.task,
    entityId: id,
    type: "task.updated",
    payload: { updatedFields: Object.keys(body) },
  })

  return NextResponse.json({ task })
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Avtorizatsiya talab qilinadi" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Ruxsat berilmagan" }, { status: 403 })
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) return NextResponse.json({ error: "CSRF token noto'g'ri" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "tasks", "delete"))) {
    return NextResponse.json({ error: "Sizda vazifalarni o'chirish huquqi yo'q" }, { status: 403 })
  }

  const workspaceId = auth.workspace.id
  const task = await taskService.findById(id, workspaceId)
  if (!task) return NextResponse.json({ error: "Vazifa topilmadi" }, { status: 404 })
  const canDeleteAllTasks = await hasPermissionForAuth(auth, "tasks:delete_all")
  if (!canDeleteAllTasks && task.ownerId !== auth.user.id) {
    return NextResponse.json({ error: "Ushbu vazifani o'chirish huquqi yo'q" }, { status: 403 })
  }

  await taskService.delete(id, workspaceId)

  await createAuditLog({
    action: AuditAction.DELETE,
    entityType: "task",
    entityId: id,
    userId: auth.user.id,
    workspaceId,
  })

  await recordTimelineEvent({
    workspaceId,
    entityType: TimelineEntityType.task,
    entityId: id,
    type: "task.deleted",
    payload: {},
  })

  return NextResponse.json({ ok: true })
}
