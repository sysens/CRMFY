import { emitEvent, recordTimelineEvent } from "@/lib/server/events"
import { TimelineEntityType } from "@/lib/shared/prisma-enums"

export interface TaskStatusEventSource {
  id: string
  title: string | null
  type: string
  ownerId: string
  contactId: string | null
  dealId: string | null
}

/**
 * Vazifa bajarilgan yoki qayta ochilganini vazifa, kontakt va bitim tarixiga yozadi hamda
 * avtomatlashtirish eventini chiqaradi. Bittalik va ommaviy amal bir xil iz qoldiradi.
 */
export async function recordTaskStatusChange(
  workspaceId: string,
  task: TaskStatusEventSource,
  done: boolean
): Promise<void> {
  const type = done ? "task.completed" : "task.reopened"

  await recordTimelineEvent({
    workspaceId,
    entityType: TimelineEntityType.task,
    entityId: task.id,
    type,
    payload: { done, title: task.title },
  })

  await emitEvent({
    name: "task.status_changed",
    workspaceId,
    entityType: TimelineEntityType.task,
    entityId: task.id,
    payload: {
      taskId: task.id,
      dealId: task.dealId,
      contactId: task.contactId,
      status: done ? "completed" : "reopened",
      isDone: done,
      title: task.title,
      taskType: task.type,
      ownerId: task.ownerId,
    },
  })

  const linkedPayload = { taskId: task.id, taskTitle: task.title, done }
  if (task.contactId) {
    await recordTimelineEvent({
      workspaceId,
      entityType: TimelineEntityType.contact,
      entityId: task.contactId,
      type,
      payload: linkedPayload,
    })
  }
  if (task.dealId) {
    await recordTimelineEvent({
      workspaceId,
      entityType: TimelineEntityType.deal,
      entityId: task.dealId,
      type,
      payload: linkedPayload,
    })
  }
}
