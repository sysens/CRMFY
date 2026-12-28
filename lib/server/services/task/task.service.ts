import * as repo from "./task.repository"
import {
  TaskAssignmentNotificationInput,
  TaskFilters,
  TaskCreateInput,
  TaskUpdateInput,
  TaskUpdateMutationData,
  TaskWhereClause,
} from "./task.types"
import { logger } from "@/lib/server/logger"
import { DateRangeStrategyFactory } from "./date-range-strategy"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { sendRealtimeNotification } from "@/lib/server/pusher"
import { bumpDashboardCacheVersion } from "@/lib/server/cache"
import { addZonedDays, startOfZonedDay } from "@/lib/server/services/analytics/time-zone"
import { getWorkspaceTimeZone } from "@/lib/server/services/analytics/workspace-time-zone"

const MAX_LIST_LIMIT = 500
const MAX_LIST_OFFSET = 10_000
const REMINDER_BATCH_SIZE = 100

// --- Helper Functions ---

/**
 * Kunlik bucket chegaralari workspace IANA timezone'ida hisoblanadi
 * (server lokal yarim tuni yoki brauzer offset'i emas).
 */
export function buildTaskDateBoundaries(timeZone: string, now: Date = new Date()) {
  return {
    startOfToday: startOfZonedDay(now, timeZone),
    startOfTomorrow: addZonedDays(now, 1, timeZone),
    startOfDayAfterTomorrow: addZonedDays(now, 2, timeZone),
    startOfNextWeek: addZonedDays(now, 8, timeZone),
  }
}

/** Foydalanuvchi mas'ul (owner) yoki ijrochi (assignee) bo'lgan vazifalar */
export function buildTaskVisibilityWhere(userId: string): TaskWhereClause {
  return {
    OR: [{ ownerId: userId }, { assignees: { some: { id: userId } } }],
  }
}

export function isTaskParticipant(
  task: { ownerId: string; assignees?: { id: string }[] | null },
  userId: string
): boolean {
  return task.ownerId === userId || (task.assignees ?? []).some((assignee) => assignee.id === userId)
}

function clampInteger(value: number | undefined, fallback: number, min: number, max: number): number {
  const numeric = Number.isFinite(value) ? Math.trunc(value as number) : fallback
  return Math.min(Math.max(numeric, min), max)
}

function sameInstant(a: Date | null | undefined, b: Date | null | undefined): boolean {
  return (a ? a.getTime() : null) === (b ? b.getTime() : null)
}

async function invalidateTaskDependentCaches(workspaceId: string) {
  // Dashboard vazifa kartalari/kalendari workspace kesh versiyasiga bog'langan
  await bumpDashboardCacheVersion(workspaceId)
}

type NotificationPushRow = {
  id: string
  workspaceId: string
  userId: string
  title: string
  body: string
  type: string
  link: string | null
  createdAt: Date
}

const NOTIFICATION_PUSH_SELECT = {
  id: true,
  workspaceId: true,
  userId: true,
  title: true,
  body: true,
  type: true,
  link: true,
  createdAt: true,
} as const

/**
 * DB'da saqlangan bildirishnomalarni foydalanuvchining shaxsiy kanaliga
 * `notification` hodisasi sifatida yuboradi (client faqat shu hodisani tinglaydi).
 */
export async function pushStoredNotifications(rows: NotificationPushRow[]): Promise<void> {
  await Promise.all(
    rows.map(async (row) => {
      try {
        await sendRealtimeNotification(
          row.workspaceId,
          "notification",
          {
            id: row.id,
            title: row.title,
            body: row.body,
            type: row.type,
            link: row.link ?? undefined,
            ts: row.createdAt.toISOString(),
          },
          { userId: row.userId }
        )
      } catch (error) {
        logger.warn({ err: error, notificationId: row.id }, "[tasks] Failed to push realtime notification")
      }
    })
  )
}

// --- Service Class ---

export class TaskService {
  async findMany(filters: TaskFilters) {
    const { workspaceId, contactId, dealId, leadId, ownerId, visibleToUserId, isDone, preset, from, to } = filters
    const take = clampInteger(filters.limit, 200, 1, MAX_LIST_LIMIT)
    const skip = clampInteger(filters.offset, 0, 0, MAX_LIST_OFFSET)

    const where: TaskWhereClause = {
      workspaceId,
      deletedAt: null,
      ...(contactId && { contactId }),
      ...(dealId && { dealId }),
      ...(leadId && { leadId }),
      ...(ownerId && { ownerId }),
      ...(isDone !== undefined && { isDone }),
      ...(visibleToUserId && { AND: [buildTaskVisibilityWhere(visibleToUserId)] }),
    }

    if (from || to) {
      where.dueAt = {}
      if (from) where.dueAt.gte = from
      if (to) where.dueAt.lt = to
    } else if (preset && preset !== "all_buckets") {
      const strategy = DateRangeStrategyFactory.getStrategy(preset)
      if (strategy) {
        const timeZone = await getWorkspaceTimeZone(workspaceId)
        const range = strategy.calculate(buildTaskDateBoundaries(timeZone))
        if (range) where.dueAt = range
      }
    }

    // Bitta ortiqcha yozuv — keyingi sahifa bor-yo'qligini aniqlash uchun
    const tasks = await repo.findTasks(where, take + 1, { skip, orderBy: filters.orderBy })
    const hasMore = tasks.length > take

    return { data: hasMore ? tasks.slice(0, take) : tasks, hasMore }
  }

  async findAllBuckets(workspaceId: string, visibleToUserId?: string) {
    const timeZone = await getWorkspaceTimeZone(workspaceId)
    const boundaries = buildTaskDateBoundaries(timeZone)
    const baseWhere: TaskWhereClause = {
      workspaceId,
      isDone: false,
      deletedAt: null,
      ...(visibleToUserId && { AND: [buildTaskVisibilityWhere(visibleToUserId)] }),
    }

    const { buckets, totals } = await repo.findTaskBuckets(baseWhere, boundaries)

    return { buckets, totals, timeZone }
  }

  async findById(id: string, workspaceId: string) {
    return repo.findTaskById(id, workspaceId)
  }

  async create(input: TaskCreateInput) {
    const { workspaceId, assigneeIds, ...data } = input

    const task = await repo.createTask({
      ...data,
      workspaceId,
      title: data.title ? data.title.charAt(0).toUpperCase() + data.title.slice(1) : data.title,
      assignees: assigneeIds?.length
        ? { connect: Array.from(new Set(assigneeIds)).map((id: string) => ({ id })) }
        : undefined,
    })

    logger.info({
      type: "business_event",
      event: "task_created",
      taskId: task.id,
      workspaceId,
    })

    await invalidateTaskDependentCaches(workspaceId)

    return this.findById(task.id, workspaceId)
  }

  /**
   * Faqat kiritilgan maydonlar yangilanadi. `assigneeIds` faqat aniq berilganda
   * (bo'sh massiv ham) ijrochilar ro'yxatini almashtiradi.
   * `existing` — eslatma holatini to'g'ri qayta tiklash uchun joriy qiymatlar.
   */
  async update(
    id: string,
    workspaceId: string,
    input: TaskUpdateInput,
    existing?: { reminderAt: Date | null; dueAt: Date }
  ) {
    const { assigneeIds, ...data } = input

    const mutation: TaskUpdateMutationData = {
      ...data,
      assignees:
        assigneeIds !== undefined
          ? { set: Array.from(new Set(assigneeIds)).map((assigneeId: string) => ({ id: assigneeId })) }
          : undefined,
    }

    // Eslatma vaqti o'zgarsa (yoki muddat o'zgarib, eslatma hali kelajakda bo'lsa)
    // eslatma qayta yuborilishi uchun reminderSent bayrog'ini tiklaymiz.
    const reminderChanged = data.reminderAt !== undefined && !sameInstant(data.reminderAt, existing?.reminderAt)
    const effectiveReminderAt = data.reminderAt !== undefined ? data.reminderAt : existing?.reminderAt ?? null
    const dueChanged = data.dueAt !== undefined && !sameInstant(data.dueAt, existing?.dueAt)
    if (
      reminderChanged ||
      (dueChanged && effectiveReminderAt !== null && effectiveReminderAt.getTime() > Date.now())
    ) {
      mutation.reminderSent = false
    }

    await repo.updateTask(id, workspaceId, mutation)

    logger.info({
      type: "business_event",
      event: "task_updated",
      taskId: id,
      workspaceId,
    })

    await invalidateTaskDependentCaches(workspaceId)

    return this.findById(id, workspaceId)
  }

  async complete(id: string, workspaceId: string, isDone: boolean) {
    await repo.updateTask(id, workspaceId, {
      isDone,
      doneAt: isDone ? new Date() : null,
    })

    logger.info({
      type: "business_event",
      event: isDone ? "task_completed" : "task_reopened",
      taskId: id,
      workspaceId,
    })

    await invalidateTaskDependentCaches(workspaceId)

    return this.findById(id, workspaceId)
  }

  async delete(id: string, workspaceId: string) {
    await repo.deleteTask(id, workspaceId)

    logger.info({
      type: "business_event",
      event: "task_deleted",
      taskId: id,
      workspaceId,
    })

    await invalidateTaskDependentCaches(workspaceId)
  }

  async invalidateCaches(workspaceId: string) {
    await invalidateTaskDependentCaches(workspaceId)
  }

  async validateContact(contactId: string, workspaceId: string) {
    return repo.findContact(contactId, workspaceId)
  }

  async validateDeal(dealId: string, workspaceId: string) {
    return repo.findDeal(dealId, workspaceId)
  }

  async validateLead(leadId: string, workspaceId: string) {
    return repo.findLead(leadId, workspaceId)
  }

  async validateOwner(ownerId: string, workspaceId: string) {
    return repo.findWorkspaceMember(workspaceId, ownerId)
  }

  async validateAssignees(workspaceId: string, assigneeIds: string[]) {
    if (assigneeIds.length === 0) return true
    const uniqueAssigneeIds = Array.from(new Set(assigneeIds))
    const count = await prisma.workspaceMember.count({
      where: {
        workspaceId,
        userId: { in: uniqueAssigneeIds },
      },
    })
    return count === uniqueAssigneeIds.length
  }

  async notifyTaskAssignment(input: TaskAssignmentNotificationInput) {
    const userIds = Array.from(new Set(input.userIds.filter(Boolean)))
    if (userIds.length === 0) return

    try {
      const rows = await repo.createTaskAssignmentNotifications({ ...input, userIds })
      await pushStoredNotifications(rows)
    } catch (error) {
      logger.warn({ error, taskId: input.taskId }, "[tasks] Failed to notify task assignees")
    }
  }
}

export const taskService = new TaskService()

function buildTaskReminderDedupeKey(taskId: string, reminderAt: Date | null): string {
  return `task_reminder:${taskId}:${reminderAt ? reminderAt.toISOString() : "none"}`
}

/**
 * Muddati kelgan eslatmalarni yuboradi. Worker va /api/cron/task-reminders
 * ikkalasi shu funksiyadan foydalanadi, shuning uchun har bir vazifa atomik
 * "claim" qilinadi (UPDATE ... WHERE reminderSent = false) — parallel
 * ishga tushganda ham bitta eslatma faqat bir marta yuboriladi.
 */
export async function processTaskReminders(): Promise<number> {
  const now = new Date()

  const tasksToRemind = await prisma.task.findMany({
    where: {
      reminderAt: { lte: now },
      reminderSent: false,
      isDone: false,
      deletedAt: null,
    },
    select: {
      id: true,
      title: true,
      reminderAt: true,
      workspaceId: true,
      ownerId: true,
      assignees: { select: { id: true } },
    },
    orderBy: { reminderAt: "asc" },
    take: REMINDER_BATCH_SIZE,
  })

  if (tasksToRemind.length === 0) {
    return 0
  }

  let processedCount = 0

  for (const task of tasksToRemind) {
    const recipientIds = Array.from(
      new Set([task.ownerId, ...task.assignees.map((assignee: { id: string }) => assignee.id)])
    ).filter((userId): userId is string => Boolean(userId))

    const title = "Vazifa eslatmasi"
    const body = `"${task.title || "Nomsiz vazifa"}" vazifasi uchun eslatma`
    const notificationData = recipientIds.map((userId) => ({
      workspaceId: task.workspaceId,
      userId,
      dedupeKey: buildTaskReminderDedupeKey(task.id, task.reminderAt),
      type: "task_reminder",
      title,
      body,
      link: `/tasks?id=${task.id}`,
    }))

    let createdRows: NotificationPushRow[] = []
    try {
      const claimed = await prisma.$transaction(async (tx: TransactionClient) => {
        // Atomik claim: boshqa jarayon allaqachon yuborgan bo'lsa (yoki eslatma
        // vaqti o'zgartirilgan bo'lsa) count = 0 bo'ladi va hech narsa yuborilmaydi.
        const claim = await tx.task.updateMany({
          where: {
            id: task.id,
            reminderSent: false,
            reminderAt: task.reminderAt,
          },
          data: { reminderSent: true },
        })
        if (claim.count !== 1) return false

        if (notificationData.length > 0) {
          createdRows = await tx.notification.createManyAndReturn({
            data: notificationData,
            skipDuplicates: true,
            select: NOTIFICATION_PUSH_SELECT,
          })
        }
        return true
      })

      if (!claimed) continue
    } catch (err) {
      logger.warn({ err, taskId: task.id }, "[task] Failed to claim task reminder")
      continue
    }

    processedCount += 1
    await pushStoredNotifications(createdRows)
  }

  logger.info({
    type: "business_event",
    event: "task_reminders_processed",
    count: processedCount,
  })

  return processedCount
}
