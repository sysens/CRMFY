import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/server/db"
import { getAuth } from "@/lib/server/auth"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { validateCsrfToken } from "@/lib/server/csrf"
import { bumpDashboardCacheVersion } from "@/lib/server/cache"
import { recordTaskStatusChange } from "@/lib/server/services/task/task-status-events"
import { markRemindersRead, silencePastReminders } from "@/lib/server/services/task/task.repository"
const MAX_BULK_ITEMS = 100

type BulkTaskRow = {
  id: string
  ownerId: string
  contactId: string | null
  dealId: string | null
  title: string | null
  type: string
  isDone?: boolean
  assignees?: { id: string }[]
}

const bulkActionSchema = z.object({
  ids: z.array(z.string()).min(1).max(MAX_BULK_ITEMS),
  done: z.boolean().optional(),
  /** true — `ids` tartibi ustun ichidagi yangi tartib (sortOrder) sifatida saqlanadi */
  reorder: z.boolean().optional(),
  /** Uzun ustunlar bo'laklab yuborilganda birinchi elementning tartib raqami */
  reorderOffset: z.number().int().min(0).max(10_000).optional(),
})

function invalidBulkBody(error: z.ZodError) {
  const tooMany = error.issues.some((issue) => issue.code === "too_big" && issue.path.join(".") === "ids")
  return NextResponse.json(
    {
      error: tooMany
        ? `Bir martada ko'pi bilan ${MAX_BULK_ITEMS} ta vazifani tanlash mumkin`
        : "So'rov ma'lumotlari noto'g'ri",
      issues: error.flatten(),
    },
    { status: 400 }
  )
}

function isParticipant(task: BulkTaskRow, userId: string): boolean {
  return task.ownerId === userId || (task.assignees ?? []).some((assignee) => assignee.id === userId)
}

export async function PATCH(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Avtorizatsiya talab qilinadi" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Ruxsat berilmagan" }, { status: 403 })
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) return NextResponse.json({ error: "CSRF token noto'g'ri" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "tasks", "edit"))) {
    return NextResponse.json({ error: "Sizda vazifalarni tahrirlash huquqi yo'q" }, { status: 403 })
  }

  const parsed = bulkActionSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return invalidBulkBody(parsed.error)

  const uniqueIds = Array.from(new Set(parsed.data.ids.map((id) => id.trim()).filter((id) => id.length > 0)))
  if (uniqueIds.length === 0) {
    return NextResponse.json({ error: "ids maydoni majburiy" }, { status: 400 })
  }
  const { done, reorder, reorderOffset = 0 } = parsed.data
  const workspaceId = auth.workspace.id
  const tasks = (await prisma.task.findMany({
    where: { id: { in: uniqueIds }, workspaceId, deletedAt: null },
    select: {
      id: true,
      ownerId: true,
      contactId: true,
      dealId: true,
      title: true,
      type: true,
      isDone: true,
      assignees: { select: { id: true } },
    },
  })) as BulkTaskRow[]
  if (tasks.length !== uniqueIds.length) {
    return NextResponse.json({ error: "Bitta yoki bir nechta vazifa topilmadi" }, { status: 404 })
  }
  const canEditAllTasks = await hasPermissionForAuth(auth, "tasks:edit_all")
  // Mas'ul yoki ijrochi bo'lgan vazifalar bilan ishlash mumkin
  const editableIds = new Set(
    tasks.filter((task) => canEditAllTasks || isParticipant(task, auth.user.id)).map((task) => task.id)
  )
  // Ustunda hamkasblar vazifalari ham turadi: tartiblashda ular o'tkazib yuboriladi (`count` kam bo'ladi)
  if (!reorder && editableIds.size < tasks.length) {
    return NextResponse.json({ error: "Bitta yoki bir nechta vazifaga kirish huquqi yo'q" }, { status: 403 })
  }

  if (reorder) {
    // Faqat tartib (sortOrder) o'zgaradi — vazifalarning muddati (dueAt) saqlanib qoladi
    const results = await prisma.$transaction(
      uniqueIds.flatMap((taskId, index) =>
        editableIds.has(taskId)
          ? [
              prisma.task.updateMany({
                where: { id: taskId, workspaceId, deletedAt: null },
                data: { sortOrder: reorderOffset + index },
              }),
            ]
          : []
      )
    )
    await bumpDashboardCacheVersion(workspaceId)
    return NextResponse.json({ count: results.reduce((sum, result) => sum + result.count, 0) })
  }

  if (done !== undefined) {
    // Holati allaqachon so'ralgan holatda bo'lgan vazifalar o'zgartirilmaydi va hodisa chiqarilmaydi
    const changedTasks = tasks.filter((task) => task.isDone !== done)
    const changedIds = changedTasks.map((task) => task.id)
    if (changedIds.length === 0) {
      return NextResponse.json({ count: 0 })
    }

    if (!done) await silencePastReminders(changedIds, workspaceId)
    const completedAt = done ? new Date() : null
    const result = await prisma.task.updateMany({
      where: {
        id: { in: changedIds },
        workspaceId,
        isDone: !done,
      },
      data: { isDone: done, doneAt: completedAt },
    })
    if (done) await markRemindersRead(changedIds, workspaceId)

    await createAuditLog({
      action: AuditAction.UPDATE,
      entityType: "task",
      entityId: "bulk",
      payload: { ids: changedIds, done, doneAt: completedAt?.toISOString() ?? null },
      userId: auth.user.id,
      workspaceId,
    })

    await bumpDashboardCacheVersion(workspaceId)

    await Promise.all(changedTasks.map((task) => recordTaskStatusChange(workspaceId, task, done)))

    return NextResponse.json({ count: result.count })
  }

  return NextResponse.json({ error: "Bajariladigan amal ko'rsatilmagan" }, { status: 400 })
}

export async function DELETE(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Avtorizatsiya talab qilinadi" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Ruxsat berilmagan" }, { status: 403 })
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) return NextResponse.json({ error: "CSRF token noto'g'ri" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "tasks", "delete"))) {
    return NextResponse.json({ error: "Sizda vazifalarni o'chirish huquqi yo'q" }, { status: 403 })
  }

  const parsed = bulkActionSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return invalidBulkBody(parsed.error)

  const uniqueIds = Array.from(new Set(parsed.data.ids.map((id) => id.trim()).filter((id) => id.length > 0)))
  if (uniqueIds.length === 0) {
    return NextResponse.json({ error: "ids maydoni majburiy" }, { status: 400 })
  }
  const workspaceId = auth.workspace.id
  const tasks = (await prisma.task.findMany({
    where: { id: { in: uniqueIds }, workspaceId, deletedAt: null },
    select: { id: true, ownerId: true, contactId: true, dealId: true, title: true, type: true },
  })) as BulkTaskRow[]
  if (tasks.length !== uniqueIds.length) {
    return NextResponse.json({ error: "Bitta yoki bir nechta vazifa topilmadi" }, { status: 404 })
  }
  const canDeleteAllTasks = await hasPermissionForAuth(auth, "tasks:delete_all")
  if (!canDeleteAllTasks) {
    const hasForeignTask = tasks.some((task: BulkTaskRow) => task.ownerId !== auth.user.id)
    if (hasForeignTask) {
      return NextResponse.json({ error: "Bitta yoki bir nechta vazifaga kirish huquqi yo'q" }, { status: 403 })
    }
  }

  const result = await prisma.task.updateMany({
    where: {
      id: { in: uniqueIds },
      workspaceId,
    },
    data: { deletedAt: new Date() },
  })
  await markRemindersRead(uniqueIds, workspaceId)

  await createAuditLog({
    action: AuditAction.DELETE,
    entityType: "task",
    entityId: "bulk",
    payload: { ids: uniqueIds },
    userId: auth.user.id,
    workspaceId,
  })

  await bumpDashboardCacheVersion(workspaceId)

  return NextResponse.json({ count: result.count })
}
