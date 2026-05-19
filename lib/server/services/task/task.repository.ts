import { prisma } from "@/lib/server/db"
import {
  TaskAssignmentNotificationInput,
  TaskCreateMutationData,
  TaskUpdateMutationData,
  TaskWhereClause,
} from "./task.types"

const TASK_LIST_SELECT = {
  id: true,
  type: true,
  title: true,
  dueAt: true,
  isDone: true,
  doneAt: true,
  contactId: true,
  dealId: true,
  leadId: true,
  ownerId: true,
  contact: { select: { id: true, name: true } },
  deal: { select: { id: true, title: true } },
  lead: { select: { id: true, title: true, name: true } },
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
  leadId: true,
  ownerId: true,
  contact: { select: { id: true, name: true, email: true } },
  deal: { select: { id: true, title: true, valueCents: true, currency: true } },
  lead: { select: { id: true, title: true, name: true } },
  owner: { select: { id: true, name: true, email: true, avatarUrl: true } },
  assignees: { select: { id: true, name: true, email: true, avatarUrl: true } },
} as const

export async function findTasks(where: TaskWhereClause, take: number) {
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

export async function findTaskBuckets(baseWhere: TaskWhereClause, dateBoundaries: DateBoundaries) {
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

export async function createTask(data: TaskCreateMutationData) {
  return prisma.task.create({
    data,
    include: {
      assignees: { select: { id: true, name: true, email: true } },
    }
  })
}

export async function updateTask(id: string, workspaceId: string, data: TaskUpdateMutationData) {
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

export async function findLead(id: string, workspaceId: string) {
  return prisma.lead.findFirst({ where: { id, workspaceId } })
}

export async function createTaskAssignmentNotifications(input: TaskAssignmentNotificationInput) {
  return prisma.notification.createMany({
    data: input.userIds.map((userId) => ({
      workspaceId: input.workspaceId,
      userId,
      dedupeKey: `task_created:${input.taskId}:${userId}`,
      type: "task_created",
      title: "Yangi vazifa biriktirildi",
      body: input.title,
      link: `/tasks?id=${input.taskId}`,
    })),
    skipDuplicates: true,
  })
}

export async function findWorkspaceMember(workspaceId: string, userId: string) {
  return prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
  })
}
