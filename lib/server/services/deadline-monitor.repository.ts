import { prisma } from "@/lib/server/db"

export interface ApproachingDeadline {
  id: string
  workspaceId: string
  applicationId: string
  type: string
  title: string
  dueDate: Date
}

export async function findApproachingDeadlines(input: {
  from: Date
  until: Date
  limit: number
}): Promise<ApproachingDeadline[]> {
  return prisma.applicationDeadline.findMany({
    where: { isCompleted: false, reminderSent: false, dueDate: { gt: input.from, lte: input.until } },
    select: { id: true, workspaceId: true, applicationId: true, type: true, title: true, dueDate: true },
    orderBy: { dueDate: "asc" },
    take: input.limit,
  })
}

/** Atomik claim: parallel ishlaganda (worker va cron) event faqat bir marta chiqadi. */
export async function claimDeadline(deadline: ApproachingDeadline): Promise<boolean> {
  const claim = await prisma.applicationDeadline.updateMany({
    where: { id: deadline.id, reminderSent: false, isCompleted: false, dueDate: deadline.dueDate },
    data: { reminderSent: true },
  })
  return claim.count > 0
}

export async function releaseDeadline(id: string): Promise<void> {
  await prisma.applicationDeadline.updateMany({ where: { id }, data: { reminderSent: false } })
}
