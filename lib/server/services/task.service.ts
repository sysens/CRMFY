import { TaskType, type Prisma } from "@prisma/client"
import { prisma } from "../db"
import { logger } from "../logger"

export interface TaskFilters {
  workspaceId: string
  contactId?: string
  dealId?: string
  ownerId?: string
  isDone?: boolean
  preset?: "overdue" | "today" | "tomorrow" | "next_week" | "all_buckets"
  from?: Date
  to?: Date
  tzOffsetMinutes?: number
  limit?: number
}

export interface TaskCreateInput {
  workspaceId: string
  type: TaskType
  title?: string
  description?: string
  dueAt: Date
  contactId?: string
  dealId?: string
  ownerId: string
  assigneeIds?: string[]
  reminderAt?: Date | null
}

export interface TaskUpdateInput {
  type?: TaskType
  title?: string
  description?: string
  dueAt?: Date
  contactId?: string | null
  dealId?: string | null
  ownerId?: string
  assigneeIds?: string[]
  reminderAt?: Date | null
  isDone?: boolean
}

const TASK_SELECT = {
  id: true,
  type: true,
  title: true,
  description: true,
  dueAt: true,
  isDone: true,
  doneAt: true,
  reminderAt: true,
  createdAt: true,
  contactId: true,
  dealId: true,
  ownerId: true,
  contact: { select: { id: true, name: true, email: true } },
  deal: { select: { id: true, title: true, valueCents: true, currency: true } },
  owner: { select: { id: true, name: true, email: true, avatarUrl: true } },
  assignees: { select: { id: true, name: true, email: true, avatarUrl: true } },
} as const

const TASK_LIST_SELECT = {
  id: true,
  type: true,
  title: true,
  dueAt: true,
  isDone: true,
  doneAt: true,
  contactId: true,
  dealId: true,
  ownerId: true,
  contact: { select: { id: true, name: true } },
  deal: { select: { id: true, title: true } },
  owner: { select: { id: true, name: true, avatarUrl: true } },
} as const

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
  const { startOfToday, startOfTomorrow, startOfDayAfterTomorrow, startOfNextWeek } = dateBoundaries(tzOffsetMinutes)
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
      where.dueAt = presetRange(preset, tzOffsetMinutes)
    }

    const tasks = await prisma.task.findMany({
      where,
      select: TASK_LIST_SELECT,
      orderBy: { dueAt: "asc" },
      take,
    })

    return { data: tasks }
  }

  async findAllBuckets(workspaceId: string, ownerId?: string, tzOffsetMinutes?: number) {
    const { startOfToday, startOfTomorrow, startOfDayAfterTomorrow, startOfNextWeek } = dateBoundaries(tzOffsetMinutes)
    const baseWhere: Prisma.TaskWhereInput = { 
      workspaceId, 
      isDone: false, 
      deletedAt: null,
      ...(ownerId && { ownerId }),
    }

    const [overdue, today, tomorrow, nextWeek] = await Promise.all([
      prisma.task.findMany({ where: { ...baseWhere, dueAt: { lt: startOfToday } }, select: TASK_LIST_SELECT, orderBy: { dueAt: "asc" }, take: 100 }),
      prisma.task.findMany({ where: { ...baseWhere, dueAt: { gte: startOfToday, lt: startOfTomorrow } }, select: TASK_LIST_SELECT, orderBy: { dueAt: "asc" }, take: 100 }),
      prisma.task.findMany({ where: { ...baseWhere, dueAt: { gte: startOfTomorrow, lt: startOfDayAfterTomorrow } }, select: TASK_LIST_SELECT, orderBy: { dueAt: "asc" }, take: 100 }),
      prisma.task.findMany({ where: { ...baseWhere, dueAt: { gte: startOfDayAfterTomorrow, lt: startOfNextWeek } }, select: TASK_LIST_SELECT, orderBy: { dueAt: "asc" }, take: 100 }),
    ])

    return { buckets: { overdue, today, tomorrow, next_week: nextWeek } }
  }

  async findById(id: string, workspaceId: string) {
    return prisma.task.findUnique({
      where: { id, workspaceId },
      select: TASK_SELECT,
    })
  }

  async create(input: TaskCreateInput) {
    const { workspaceId, assigneeIds, ...data } = input

    const task = await prisma.task.create({
      data: {
        ...data,
        workspaceId,
        title: data.title ? data.title.charAt(0).toUpperCase() + data.title.slice(1) : data.title,
        assignees: assigneeIds ? { connect: assigneeIds.map(id => ({ id })) } : undefined,
      },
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

    const task = await prisma.task.update({
      where: { id, workspaceId },
      data: {
        ...data,
        assignees: assigneeIds ? { set: assigneeIds.map(id => ({ id })) } : undefined,
      },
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
    const task = await prisma.task.update({
      where: { id, workspaceId },
      data: {
        isDone,
        doneAt: isDone ? new Date() : null,
      },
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
    await prisma.task.update({
      where: { id, workspaceId },
      data: { deletedAt: new Date() },
    })

    logger.info({
      type: "business_event",
      event: "task_deleted",
      taskId: id,
      workspaceId,
    })
  }

  async validateContact(contactId: string, workspaceId: string) {
    return prisma.contact.findFirst({ where: { id: contactId, workspaceId } })
  }

  async validateDeal(dealId: string, workspaceId: string) {
    return prisma.deal.findFirst({ where: { id: dealId, workspaceId } })
  }

  async validateOwner(ownerId: string, workspaceId: string) {
    return prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: ownerId } },
    })
  }
}

export const taskService = new TaskService()
