import { Prisma, Task } from "@prisma/client"
import { prisma } from "@/lib/server/db"
import { TaskFilters } from "./task.types"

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

export async function findTasks(where: Prisma.TaskWhereInput, take: number) {
  return prisma.task.findMany({
    where,
    select: TASK_LIST_SELECT,
    orderBy: { dueAt: "asc" },
    take,
  })
}

type DateBoundaries = {
  startOfToday: Date
  startOfTomorrow: Date
  startOfDayAfterTomorrow: Date
  startOfNextWeek: Date
}

export async function findTaskBuckets(baseWhere: Prisma.TaskWhereInput, dateBoundaries: DateBoundaries) {
  const { startOfToday, startOfTomorrow, startOfDayAfterTomorrow, startOfNextWeek } = dateBoundaries

  // Parallel queries for buckets
  const [overdue, today, tomorrow, nextWeek] = await Promise.all([
    prisma.task.findMany({
      where: { ...baseWhere, dueAt: { lt: startOfToday } },
      select: TASK_LIST_SELECT,
      orderBy: { dueAt: "asc" },
      take: 100
    }),
    prisma.task.findMany({
      where: { ...baseWhere, dueAt: { gte: startOfToday, lt: startOfTomorrow } },
      select: TASK_LIST_SELECT,
      orderBy: { dueAt: "asc" },
      take: 100
    }),
    prisma.task.findMany({
      where: { ...baseWhere, dueAt: { gte: startOfTomorrow, lt: startOfDayAfterTomorrow } },
      select: TASK_LIST_SELECT,
      orderBy: { dueAt: "asc" },
      take: 100
    }),
    prisma.task.findMany({
      where: { ...baseWhere, dueAt: { gte: startOfDayAfterTomorrow, lt: startOfNextWeek } },
      select: TASK_LIST_SELECT,
      orderBy: { dueAt: "asc" },
      take: 100
    }),
  ])

  return { overdue, today, tomorrow, next_week: nextWeek }
}

export async function findTaskById(id: string, workspaceId: string) {
  return prisma.task.findUnique({
    where: { id, workspaceId },
    select: TASK_SELECT,
  })
}

// --- Write Operations ---

export async function createTask(data: Prisma.TaskUncheckedCreateInput) {
  return prisma.task.create({
    data,
    include: {
      assignees: { select: { id: true, name: true, email: true } },
    }
  })
}

export async function updateTask(id: string, workspaceId: string, data: Prisma.TaskUncheckedUpdateInput) {
  return prisma.task.update({
    where: { id, workspaceId },
    data,
  })
}

export async function deleteTask(id: string, workspaceId: string) {
  return prisma.task.update({
    where: { id, workspaceId },
    data: { deletedAt: new Date() },
  })
}

// --- Validation Helpers ---

export async function findContact(id: string, workspaceId: string) {
  return prisma.contact.findFirst({ where: { id, workspaceId } })
}

export async function findDeal(id: string, workspaceId: string) {
  return prisma.deal.findFirst({ where: { id, workspaceId } })
}

export async function findWorkspaceMember(workspaceId: string, userId: string) {
  return prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
  })
}
