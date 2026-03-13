import { TaskType, TimelineEntityType } from "@/lib/shared/prisma-enums"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { recordTimelineEvent } from "@/lib/server/events"
import { taskService } from "@/lib/server/services/task/task.service"
import { validateCsrfToken } from "@/lib/server/csrf"

const updateSchema = z.object({
  type: z.nativeEnum(TaskType).optional(),
  title: z.string().trim().min(1).nullable().optional(),
  description: z.string().trim().nullable().optional(),
  dueAt: z.string().datetime().optional(),
  contactId: z.string().trim().nullable().optional(),
  dealId: z.string().trim().nullable().optional(),
  ownerId: z.string().trim().optional(),
  assigneeIds: z.array(z.string()).optional(),
  reminderAt: z.string().datetime().nullable().optional(),
})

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
  if (!canViewAllTasks && task.ownerId !== auth.user.id) {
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
    return NextResponse.json({ error: "So'rov ma'lumotlari noto'g'ri" }, { status: 400 })
  }

  const workspaceId = auth.workspace.id
  const existingTask = await taskService.findById(id, workspaceId)
  if (!existingTask) return NextResponse.json({ error: "Vazifa topilmadi" }, { status: 404 })
  const canEditAllTasks = await hasPermissionForAuth(auth, "tasks:edit_all")
  if (!canEditAllTasks && existingTask.ownerId !== auth.user.id) {
    return NextResponse.json({ error: "Ushbu vazifani tahrirlash huquqi yo'q" }, { status: 403 })
  }

  const body = parsed.data
  if (body.ownerId !== undefined) {
    if (!canEditAllTasks && body.ownerId !== auth.user.id) {
      return NextResponse.json({ error: "Siz vazifani boshqa xodimga o'tkaza olmaysiz" }, { status: 403 })
    }
    const owner = await taskService.validateOwner(body.ownerId, workspaceId)
    if (!owner) return NextResponse.json({ error: "Mas'ul xodim workspace'da topilmadi" }, { status: 400 })
  }
  if (body.assigneeIds?.length) {
    const assigneesValid = await taskService.validateAssignees(workspaceId, body.assigneeIds)
    if (!assigneesValid) {
      return NextResponse.json({ error: "Bitta yoki bir nechta ijrochi workspace'da topilmadi" }, { status: 400 })
    }
  }
  if (body.contactId !== undefined && body.contactId !== null) {
    const contact = await taskService.validateContact(body.contactId, workspaceId)
    if (!contact) return NextResponse.json({ error: "Kontakt topilmadi" }, { status: 404 })
  }
  if (body.dealId !== undefined && body.dealId !== null) {
    const deal = await taskService.validateDeal(body.dealId, workspaceId)
    if (!deal) return NextResponse.json({ error: "Bitim topilmadi" }, { status: 404 })
  }

  const task = await taskService.update(id, workspaceId, {
    type: body.type,
    title: body.title ?? undefined,
    description: body.description ?? undefined,
    dueAt: body.dueAt ? new Date(body.dueAt) : undefined,
    contactId: body.contactId,
    dealId: body.dealId,
    ownerId: body.ownerId,
    assigneeIds: body.assigneeIds,
    reminderAt: body.reminderAt ? new Date(body.reminderAt) : (body.reminderAt === null ? null : undefined),
  })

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
