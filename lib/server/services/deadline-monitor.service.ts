import { emitEventOrThrow } from "@/lib/server/events"
import { TimelineEntityType } from "@/lib/shared/prisma-enums"
import * as repository from "./deadline-monitor.repository"

const APPROACHING_WINDOW_MS = 3 * 24 * 60 * 60 * 1000
const BATCH_SIZE = 100

/**
 * Tugashiga 3 kun yoki kamroq qolgan ariza muddatlari uchun bir martalik
 * `deadline.approaching` eventini chiqaradi ("Muddat yaqinlashganda" workflow'lari shu bilan ishlaydi).
 */
export async function processApproachingDeadlines(now: Date = new Date()): Promise<number> {
  const deadlines = await repository.findApproachingDeadlines({
    from: now,
    until: new Date(now.getTime() + APPROACHING_WINDOW_MS),
    limit: BATCH_SIZE,
  })

  let emitted = 0
  for (const deadline of deadlines) {
    if (!(await repository.claimDeadline(deadline))) {
      continue
    }
    try {
      await emitEventOrThrow({
        name: "deadline.approaching",
        workspaceId: deadline.workspaceId,
        entityType: TimelineEntityType.deal,
        entityId: deadline.id,
        payload: {
          workspaceId: deadline.workspaceId,
          deadlineId: deadline.id,
          applicationId: deadline.applicationId,
          type: deadline.type,
          title: deadline.title,
          dueDate: deadline.dueDate.toISOString(),
        },
      })
      emitted += 1
    } catch (error) {
      await repository.releaseDeadline(deadline.id)
      throw error
    }
  }
  return emitted
}
