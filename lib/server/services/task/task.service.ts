import * as repo from "./task.repository"
import {
  TaskAssignmentNotificationInput,
  TaskFilters,
  TaskCreateInput,
  TaskUpdateInput,
  TaskWhereClause,
} from "./task.types"
import { logger } from "@/lib/server/logger"
import { DateRangeStrategyFactory } from "./date-range-strategy"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { sendRealtimeNotification } from "@/lib/server/pusher"

// --- Helper Functions ---

function dateBoundaries(tzOffsetMinutes?: number) {
  const offsetMinutes = Number.isFinite(tzOffsetMinutes) ? Number(tzOffsetMinutes) : 0
  const now = new Date()
  const clientNow = new Date(now.getTime() - offsetMinutes * 60_000)
  const startOfToday = new Date(clientNow)
  startOfToday.setHours(0, 0, 0, 0)

  const startOfTomorrow = new Date(startOfToday)
  startOfTomorrow.setDate(startOfTomorrow.getDate() + 1)

  const startOfDayAfterTomorrow = new Date(startOfTomorrow)
  startOfDayAfterTomorrow.setDate(startOfDayAfterTomorrow.getDate() + 1)

  const startOfNextWeek = new Date(startOfToday)
  startOfNextWeek.setDate(startOfNextWeek.getDate() + 8)

  return { startOfToday, startOfTomorrow, startOfDayAfterTomorrow, startOfNextWeek }
}

/**
 * Calculates date range using Strategy Pattern
 * Now follows Open/Closed Principle - open for extension, closed for modification
 */
function presetRange(preset: string, tzOffsetMinutes?: number) {
  const boundaries = dateBoundaries(tzOffsetMinutes)
  const strategy = DateRangeStrategyFactory.getStrategy(preset)
  return strategy ? strategy.calculate(boundaries) : undefined
}

// --- Service Class ---

export class TaskService {
  async findMany(filters: TaskFilters) {
    const { workspaceId, contactId, dealId, leadId, ownerId, isDone, preset, from, to, tzOffsetMinutes, limit = 200 } = filters
    const take = Math.min(Math.max(limit, 1), 500)

    const where: TaskWhereClause = {
      workspaceId,
      deletedAt: null,
      ...(contactId && { contactId }),
      ...(dealId && { dealId }),
      ...(leadId && { leadId }),
      ...(ownerId && { ownerId }),
      ...(isDone !== undefined && { isDone }),
    }

    if (from || to) {
      where.dueAt = {}
      if (from) where.dueAt.gte = from
      if (to) where.dueAt.lt = to
    } else if (preset && preset !== "all_buckets") {
      const range = presetRange(preset, tzOffsetMinutes)
      if (range) where.dueAt = range
    }

    const tasks = await repo.findTasks(where, take)

    return { data: tasks }
  }

  async findAllBuckets(workspaceId: string, ownerId?: string, tzOffsetMinutes?: number) {
    const boundaries = dateBoundaries(tzOffsetMinutes)
    const baseWhere: TaskWhereClause = {
      workspaceId,
      isDone: false,
      deletedAt: null,
      ...(ownerId && { ownerId }),
    }

    const buckets = await repo.findTaskBuckets(baseWhere, boundaries)

    return { buckets }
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
      assignees: assigneeIds ? { connect: assigneeIds.map((id: string) => ({ id })) } : undefined,
    })

    logger.info({
      type: "business_event",
      event: "task_created",
      taskId: task.id,
      workspaceId,
    })

    return this.findById(task.id, workspaceId)
  }

  async update(id: string, workspaceId: string, input: TaskUpdateInput) {
    const { assigneeIds, ...data } = input

    await repo.updateTask(id, workspaceId, {
      ...data,
      assignees: assigneeIds ? { set: assigneeIds.map((id: string) => ({ id })) } : undefined,
    })

    logger.info({
      type: "business_event",
      event: "task_updated",
      taskId: id,
      workspaceId,
    })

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
    if (input.userIds.length === 0) return

    try {
      await repo.createTaskAssignmentNotifications(input)

      await Promise.all(
        input.userIds.map((userId) =>
          sendRealtimeNotification(
            input.workspaceId,
            "TASK_CREATED",
            {
              title: "Yangi vazifa biriktirildi",
              description: input.title,
              link: `/tasks?id=${input.taskId}`,
              taskId: input.taskId,
            },
            { userId }
          )
        )
      )
    } catch (error) {
      logger.warn({ error, taskId: input.taskId }, "[tasks] Failed to notify task assignees")
    }
  }
}

export const taskService = new TaskService()

function buildTaskReminderDedupeKey(taskId: string, reminderAt: Date | null): string {
  return `task_reminder:${taskId}:${reminderAt ? reminderAt.toISOString() : "none"}`
}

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
      dueAt: true,
      workspaceId: true,
      ownerId: true,
      owner: { select: { id: true, name: true } },
    },
    take: 100,
  })

  if (tasksToRemind.length === 0) {
    return 0
  }

  const taskIds = tasksToRemind.map((task: (typeof tasksToRemind)[number]) => task.id)
  
  const notifications = tasksToRemind
    .filter((task: (typeof tasksToRemind)[number]) => task.ownerId)
    .map((task: (typeof tasksToRemind)[number]) => ({
      workspaceId: task.workspaceId,
      userId: task.ownerId!,
      dedupeKey: buildTaskReminderDedupeKey(task.id, task.reminderAt),
      type: "task_reminder",
      title: "Vazifa eslatmasi",
      body: `"${task.title}" vazifasi uchun eslatma`,
      link: `/tasks?id=${task.id}`,
    }))

  await prisma.$transaction(async (tx: TransactionClient) => {
    if (notifications.length > 0) {
      await tx.notification.createMany({
        data: notifications,
        skipDuplicates: true,
      })
    }

    await tx.task.updateMany({
      where: {
        id: { in: taskIds },
        reminderSent: false,
      },
      data: { reminderSent: true },
    })
  })

  for (const task of tasksToRemind.filter((task: (typeof tasksToRemind)[number]) => task.ownerId)) {
    try {
      await sendRealtimeNotification(task.workspaceId, "TASK_REMINDER", {
        title: "Vazifa eslatmasi",
        description: `"${task.title}" vazifasi uchun eslatma`,
        link: `/tasks?id=${task.id}`,
        taskId: task.id,
      }, {
        userId: task.ownerId,
      })
    } catch (err) {
      logger.warn({ err, taskId: task.id }, "[task] Failed to send realtime task reminder")
    }
  }

  logger.info({
    type: "business_event",
    event: "task_reminders_processed",
    count: tasksToRemind.length,
  })

  return tasksToRemind.length
}
