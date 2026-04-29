import { prisma } from "../db"
import type { AutomationContext } from "./types"
import type { GetTaskInformationActionConfig } from "./schemas"
import {
  recordAutomationRuntimeTimeline,
  selectRuntimeFields,
  upsertAutomationDetails,
} from "./automation-runtime-store"
import type { JsonObject } from "@/lib/shared/json"

type TaskInfo = {
  id: string
  title: string | null
  type: string
  ownerId: string
  dueAt: Date
  isDone: boolean
  doneAt: Date | null
  reminderAt: Date | null
  reminderSent: boolean
  description: string | null
}

function taskToRuntimeInfo(task: TaskInfo): JsonObject {
  return {
    id: task.id,
    title: task.title,
    type: task.type,
    ownerId: task.ownerId,
    dueAt: task.dueAt.toISOString(),
    isDone: task.isDone,
    doneAt: task.doneAt?.toISOString() ?? null,
    reminderAt: task.reminderAt?.toISOString() ?? null,
    reminderSent: task.reminderSent,
    description: task.description,
  }
}

async function resolveTask(input: {
  workspaceId: string
  dealId: string
  config: GetTaskInformationActionConfig
}): Promise<TaskInfo | null> {
  if (input.config.taskReference === "by_id" && input.config.taskId) {
    return prisma.task.findFirst({
      where: {
        id: input.config.taskId,
        workspaceId: input.workspaceId,
        dealId: input.dealId,
        deletedAt: null,
      },
      select: {
        id: true,
        title: true,
        type: true,
        ownerId: true,
        dueAt: true,
        isDone: true,
        doneAt: true,
        reminderAt: true,
        reminderSent: true,
        description: true,
      },
    })
  }

  return prisma.task.findFirst({
    where: {
      workspaceId: input.workspaceId,
      dealId: input.dealId,
      deletedAt: null,
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      title: true,
      type: true,
      ownerId: true,
      dueAt: true,
      isDone: true,
      doneAt: true,
      reminderAt: true,
      reminderSent: true,
      description: true,
    },
  })
}

export async function handleGetTaskInformationAction(
  config: GetTaskInformationActionConfig,
  { ctx, deal }: AutomationContext
) {
  const task = await resolveTask({ workspaceId: ctx.workspaceId, dealId: deal.id, config })
  if (!task) {
    await recordAutomationRuntimeTimeline({
      workspaceId: ctx.workspaceId,
      deal,
      type: "automation.task_information_missing",
      payload: { taskId: config.taskId ?? null, taskReference: config.taskReference },
    })
    return
  }

  const values = selectRuntimeFields(taskToRuntimeInfo(task), config.fields)
  await upsertAutomationDetails({
    workspaceId: ctx.workspaceId,
    entityType: "automation_runtime",
    entityId: deal.id,
    detailsType: "task_information",
    values,
    updatedByUserId: deal.ownerId,
  })

  if (config.writeToTimeline) {
    await recordAutomationRuntimeTimeline({
      workspaceId: ctx.workspaceId,
      deal,
      type: "automation.task_information_collected",
      payload: { taskId: task.id, fields: values },
    })
  }
}
