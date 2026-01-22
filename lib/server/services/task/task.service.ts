import { Prisma } from "@prisma/client"
import * as repo from "./task.repository"
import { TaskFilters, TaskCreateInput, TaskUpdateInput } from "./task.types"
import { logger } from "@/lib/server/logger"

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

function presetRange(preset: string, tzOffsetMinutes?: number) {
  const boundaries = dateBoundaries(tzOffsetMinutes)
  const { startOfToday, startOfTomorrow, startOfDayAfterTomorrow, startOfNextWeek } = boundaries
  switch (preset) {
    case "overdue":
      return { lt: startOfToday }
    case "today":
      return { gte: startOfToday, lt: startOfTomorrow }
    case "tomorrow":
      return { gte: startOfTomorrow, lt: startOfDayAfterTomorrow }
    case "next_week":
      return { gte: startOfDayAfterTomorrow, lt: startOfNextWeek }
    default:
      return undefined
  }
}

// --- Service Class ---

export class TaskService {
  async findMany(filters: TaskFilters) {
    const { workspaceId, contactId, dealId, ownerId, isDone, preset, from, to, tzOffsetMinutes, limit = 200 } = filters
    const take = Math.min(Math.max(limit, 1), 500)

    const where: Prisma.TaskWhereInput = {
      workspaceId,
      deletedAt: null,
      ...(contactId && { contactId }),
      ...(dealId && { dealId }),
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
    const baseWhere: Prisma.TaskWhereInput = {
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
      assignees: assigneeIds ? { connect: assigneeIds.map(id => ({ id })) } : undefined,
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
      assignees: assigneeIds ? { set: assigneeIds.map(id => ({ id })) } : undefined,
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

  async validateOwner(ownerId: string, workspaceId: string) {
    return repo.findWorkspaceMember(workspaceId, ownerId)
  }
}

export const taskService = new TaskService()

export async function processTaskReminders() {
  // Logic to find and process tasks with due reminders
  // For now, valid stub to fix build
  logger.info("Processing task reminders...")
  // Implementation would go here: find tasks where reminderAt <= now && !reminderSent && !isDone
  return 0
}
