import { prisma } from "@/lib/server/db"
import { logger } from "@/lib/server/logger"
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
  description: true,
  dueAt: true,
  isDone: true,
  doneAt: true,
  reminderAt: true,
  sortOrder: true,
  contactId: true,
  dealId: true,
  leadId: true,
  ownerId: true,
  contact: { select: { id: true, name: true } },
  deal: { select: { id: true, title: true } },
  lead: { select: { id: true, title: true, name: true } },
  owner: { select: { id: true, name: true, avatarUrl: true } },
  assignees: { select: { id: true, name: true, avatarUrl: true } },
} as const

/** Har bir kunlik bucket uchun maksimal vazifalar soni (to'liq son `totals`da qaytadi) */
export const TASK_BUCKET_LIMIT = 200

const TASK_SELECT = {
  id: true,
  type: true,
  title: true,
  description: true,
  dueAt: true,
  isDone: true,
  doneAt: true,
  reminderAt: true,
  reminderSent: true,
  sortOrder: true,
  createdAt: true,
  contactId: true,
  dealId: true,
  leadId: true,
  ownerId: true,
  contact: { select: { id: true, name: true, email: true } },
  // Summa yo'q: vazifani bitimlarni ko'rish huquqi yo'q xodim ham ochadi
  deal: { select: { id: true, title: true } },
  lead: { select: { id: true, title: true, name: true } },
  owner: { select: { id: true, name: true, email: true, avatarUrl: true } },
  assignees: { select: { id: true, name: true, email: true, avatarUrl: true } },
} as const

/**
 * Vazifa o'zi tegishli yozuv (bitim, bo'lmasa lid, bo'lmasa kontakt) bilan birga yo'qoladi va u savatchadan
 * qaytsa, qaytib ko'rinadi. Lid va kontakt o'chirilganda vazifa qatoriga tegilmaydi, shuning uchun o'qishda filtrlanadi.
 */
export const LIVE_PARENT_TASK_WHERE = {
  OR: [
    { deal: { deletedAt: null } },
    { dealId: null, lead: { deletedAt: null } },
    { dealId: null, leadId: null, contact: { deletedAt: null } },
    { dealId: null, leadId: null, contactId: null },
  ],
} satisfies TaskWhereClause

export async function findTasks(
  where: TaskWhereClause,
  take: number,
  options: { skip?: number; orderBy?: "dueAt" | "doneAt" } = {}
) {
  return prisma.task.findMany({
    where,
    select: TASK_LIST_SELECT,
    orderBy:
      options.orderBy === "doneAt"
        ? [{ doneAt: { sort: "desc", nulls: "last" } }, { id: "asc" }]
        : [{ dueAt: "asc" }, { id: "asc" }],
    take,
    ...(options.skip ? { skip: options.skip } : {}),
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

  const bucketWheres = {
    overdue: { ...baseWhere, dueAt: { lt: startOfToday } },
    today: { ...baseWhere, dueAt: { gte: startOfToday, lt: startOfTomorrow } },
    tomorrow: { ...baseWhere, dueAt: { gte: startOfTomorrow, lt: startOfDayAfterTomorrow } },
    next_week: { ...baseWhere, dueAt: { gte: startOfDayAfterTomorrow, lt: startOfNextWeek } },
    later: { ...baseWhere, dueAt: { gte: startOfNextWeek } },
  } satisfies Record<string, TaskWhereClause>

  const loadBucket = (where: TaskWhereClause) =>
    prisma.task.findMany({
      where,
      select: TASK_LIST_SELECT,
      orderBy: [{ dueAt: "asc" }, { id: "asc" }],
      take: TASK_BUCKET_LIMIT,
    })

  // Parallel queries for buckets
  const [overdue, today, tomorrow, nextWeek, later] = await Promise.all([
    loadBucket(bucketWheres.overdue),
    loadBucket(bucketWheres.today),
    loadBucket(bucketWheres.tomorrow),
    loadBucket(bucketWheres.next_week),
    loadBucket(bucketWheres.later),
  ])

  // To'liq son faqat limitga yetgan bucket'lar uchun alohida sanaladi
  const countIfTruncated = async (rows: unknown[], where: TaskWhereClause) =>
    rows.length >= TASK_BUCKET_LIMIT ? prisma.task.count({ where }) : rows.length

  const [overdueTotal, todayTotal, tomorrowTotal, nextWeekTotal, laterTotal] = await Promise.all([
    countIfTruncated(overdue, bucketWheres.overdue),
    countIfTruncated(today, bucketWheres.today),
    countIfTruncated(tomorrow, bucketWheres.tomorrow),
    countIfTruncated(nextWeek, bucketWheres.next_week),
    countIfTruncated(later, bucketWheres.later),
  ])

  return {
    buckets: { overdue, today, tomorrow, next_week: nextWeek, later },
    totals: {
      overdue: overdueTotal,
      today: todayTotal,
      tomorrow: tomorrowTotal,
      next_week: nextWeekTotal,
      later: laterTotal,
    },
  }
}

export async function findTaskById(id: string, workspaceId: string) {
  return prisma.task.findFirst({
    where: { id, workspaceId, deletedAt: null, ...LIVE_PARENT_TASK_WHERE },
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

/** Qayta ochiladigan vazifaning vaqti o'tib ketgan eslatmasi darhol yuborilib ketmasin */
export async function silencePastReminders(ids: string[], workspaceId: string) {
  return prisma.task.updateMany({
    where: { id: { in: ids }, workspaceId, reminderAt: { lte: new Date() } },
    data: { reminderSent: true },
  })
}

/**
 * Bajarilgan yoki o'chirilgan vazifaning eslatmasi qo'ng'iroqchada o'qilmagan bo'lib qolmasin.
 * Vazifa allaqachon saqlangan: bu yerdagi xato amalni bekor qilmaydi.
 */
export async function markRemindersRead(ids: string[], workspaceId: string) {
  try {
    await prisma.notification.updateMany({
      where: {
        workspaceId,
        type: "task_reminder",
        isRead: false,
        link: { in: ids.map((id) => `/tasks?id=${id}`) },
      },
      data: { isRead: true },
    })
  } catch (err) {
    logger.warn({ err, workspaceId }, "[tasks] Failed to mark task reminders as read")
  }
}

export async function deleteTask(id: string, workspaceId: string) {
  return prisma.task.update({
    where: { id, workspaceId },
    data: { deletedAt: new Date() },
  })
}

// --- Validation Helpers ---

export async function findContact(id: string, workspaceId: string) {
  return prisma.contact.findFirst({ where: { id, workspaceId, deletedAt: null } })
}

export async function findDeal(id: string, workspaceId: string) {
  return prisma.deal.findFirst({ where: { id, workspaceId, deletedAt: null } })
}

export async function findLead(id: string, workspaceId: string) {
  return prisma.lead.findFirst({ where: { id, workspaceId, deletedAt: null } })
}

export async function createTaskAssignmentNotifications(input: TaskAssignmentNotificationInput) {
  return prisma.notification.createManyAndReturn({
    data: input.userIds.map((userId) => ({
      workspaceId: input.workspaceId,
      userId,
      // Vaqt qismi: vazifadan chiqarilib, keyin qayta biriktirilgan xodimga ham xabar boradi
      dedupeKey: `task_created:${input.taskId}:${userId}:${Date.now()}`,
      type: "task_created",
      title: "Yangi vazifa biriktirildi",
      body: input.title,
      link: `/tasks?id=${input.taskId}`,
    })),
    skipDuplicates: true,
    select: {
      id: true,
      workspaceId: true,
      userId: true,
      title: true,
      body: true,
      type: true,
      link: true,
      createdAt: true,
    },
  })
}

export async function findWorkspaceMember(workspaceId: string, userId: string) {
  return prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
  })
}
