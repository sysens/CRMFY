import { TaskType, TimelineEntityType } from "@/lib/shared/prisma-enums"
import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { recordTimelineEvent } from "@/lib/server/events"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import {
  findTaskLinkError,
  taskDateTimeSchema,
  taskDescriptionSchema,
  taskInputErrorMessage,
  taskTitleSchema,
} from "@/lib/server/services/task/task-input"
import { taskService } from "@/lib/server/services/task/task.service"
import { badRequest, notFound, forbidden, jsonSuccess } from "@/lib/server/responses"

type TaskPreset = "overdue" | "today" | "tomorrow" | "next_week" | "later" | "all_buckets"

const createSchema = z.object({
  type: z.nativeEnum(TaskType),
  title: taskTitleSchema.optional(),
  description: taskDescriptionSchema.optional(),
  dueAt: taskDateTimeSchema,
  contactId: z.string().trim().optional(),
  dealId: z.string().trim().optional(),
  leadId: z.string().trim().optional(),
  ownerId: z.string().trim().optional(),
  assigneeIds: z.array(z.string()).optional(),
  reminderAt: taskDateTimeSchema.nullable().optional(),
})

function parsePreset(value: string | null): TaskPreset | null {
  if (!value) return null
  if (value === "overdue" || value === "today" || value === "tomorrow" || value === "next_week" || value === "later" || value === "all_buckets") return value
  return null
}

const MAX_TASK_LIMIT = 500
const MAX_TASK_OFFSET = 10_000

function parseBoundedInt(value: string | null, fallback: number, min: number, max: number): number | null {
  if (value === null || value.trim() === "") return fallback
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return null
  return Math.min(Math.max(Math.trunc(parsed), min), max)
}

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "tasks", "view"))) {
    return forbidden("Sizda vazifalarni ko'rish huquqi yo'q")
  }

  const url = new URL(req.url)
  const presetParam = url.searchParams.get("preset")
  const includeDone = url.searchParams.get("includeDone") === "true"
  const doneParamRaw = url.searchParams.get("done")
  const doneParam = doneParamRaw === null ? undefined : doneParamRaw === "true" ? true : doneParamRaw === "false" ? false : null
  const contactId = url.searchParams.get("contactId") || undefined
  const dealId = url.searchParams.get("dealId") || undefined
  const leadId = url.searchParams.get("leadId") || undefined
  const ownerId = url.searchParams.get("ownerId") || undefined
  const canViewAllTasks = await hasPermissionForAuth(auth, "tasks:view_all")
  // tasks:view_all bo'lmasa: foydalanuvchi mas'ul YOKI ijrochi bo'lgan vazifalar
  const visibleToUserId = canViewAllTasks ? undefined : auth.user.id

  if (presetParam === "all_buckets") {
    const result = await taskService.findAllBuckets(auth.workspace.id, visibleToUserId)
    return jsonSuccess(result)
  }

  if (presetParam && !parsePreset(presetParam)) {
    return badRequest("Noto'g'ri preset parametri")
  }

  if (doneParam === null) {
    return badRequest("Noto'g'ri done parametri")
  }

  const limit = parseBoundedInt(url.searchParams.get("limit"), 200, 1, MAX_TASK_LIMIT)
  if (limit === null) {
    return badRequest("Noto'g'ri limit qiymati")
  }

  const offset = parseBoundedInt(url.searchParams.get("offset"), 0, 0, MAX_TASK_OFFSET)
  if (offset === null) {
    return badRequest("Noto'g'ri offset qiymati")
  }

  const fromParam = url.searchParams.get("from")
  const toParam = url.searchParams.get("to")
  const fromDate = fromParam ? new Date(fromParam) : undefined
  const toDate = toParam ? new Date(toParam) : undefined
  if ((fromDate && Number.isNaN(fromDate.getTime())) || (toDate && Number.isNaN(toDate.getTime()))) {
    return badRequest("Noto'g'ri sana oralig'i")
  }
  if (fromDate && toDate && fromDate > toDate) {
    return badRequest("Noto'g'ri sana oralig'i")
  }

  const isDone = doneParam !== undefined ? doneParam : (includeDone ? undefined : false)
  const result = await taskService.findMany({
    workspaceId: auth.workspace.id,
    contactId,
    dealId,
    leadId,
    ownerId,
    visibleToUserId,
    isDone,
    preset: parsePreset(presetParam) || undefined,
    from: fromDate,
    to: toDate,
    limit,
    offset,
    // Bajarilganlar ro'yxati: eng so'nggi bajarilgani birinchi
    orderBy: isDone === true ? "doneAt" : "dueAt",
  })

  return jsonSuccess({ tasks: result.data, hasMore: result.hasMore })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "tasks", "create"))) {
    return forbidden("Sizda vazifa yaratish huquqi yo'q")
  }

  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest(taskInputErrorMessage(parsed.error), parsed.error.flatten() as Record<string, unknown>)
  }

  const body = parsed.data
  const workspaceId = auth.workspace.id
  const dueAt = new Date(body.dueAt)
  if (Number.isNaN(dueAt.getTime())) {
    return badRequest("Noto'g'ri dueAt qiymati")
  }
  if (body.reminderAt && new Date(body.reminderAt) >= dueAt) {
    return badRequest("Eslatma vaqti vazifa muddatidan oldin bo'lishi kerak")
  }

  const linkError = await findTaskLinkError(auth, workspaceId, body)
  if (linkError) return notFound(linkError)

  let ownerId = body.ownerId ?? auth.user.id
  const canEditAllTasks = await hasPermissionForAuth(auth, "tasks:edit_all")
  if (!canEditAllTasks) {
    if (ownerId !== auth.user.id) {
      return forbidden("Siz faqat o'zingizga biriktiriladigan vazifa yarata olasiz")
    }
    ownerId = auth.user.id
  }

  const member = await taskService.validateOwner(ownerId, workspaceId)
  if (!member) return badRequest("Mas'ul xodim ushbu workspace'da topilmadi")

  if (body.assigneeIds?.length) {
    const assigneesValid = await taskService.validateAssignees(workspaceId, body.assigneeIds)
    if (!assigneesValid) return badRequest("Bitta yoki bir nechta ijrochi workspace'da topilmadi")
  }

  const task = await taskService.create({
    workspaceId,
    type: body.type,
    title: body.title,
    description: body.description?.trim(),
    dueAt,
    contactId: body.contactId,
    dealId: body.dealId,
    leadId: body.leadId,
    ownerId,
    assigneeIds: body.assigneeIds,
    reminderAt: body.reminderAt ? new Date(body.reminderAt) : null,
  })

  await createAuditLog({
    action: AuditAction.CREATE,
    entityType: "task",
    entityId: task!.id,
    payload: body,
    userId: auth.user.id,
    workspaceId,
    req,
  })

  await recordTimelineEvent({
    workspaceId,
    entityType: TimelineEntityType.task,
    entityId: task!.id,
    type: "task.created",
    payload: {
      type: task!.type,
      title: task!.title,
      dueAt: task!.dueAt,
      contactId: task!.contactId,
      dealId: task!.dealId,
      leadId: task!.leadId,
      ownerId: task!.ownerId,
    },
  })

  const notificationUserIds = Array.from(
    new Set([task!.ownerId, ...(task!.assignees ?? []).map((assignee) => assignee.id)])
  ).filter((userId): userId is string => Boolean(userId) && userId !== auth.user.id)

  await taskService.notifyTaskAssignment({
    workspaceId,
    taskId: task!.id,
    title: task!.title || "Yangi vazifa",
    userIds: notificationUserIds,
  })

  return jsonSuccess({ task })
})
