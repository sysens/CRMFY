import { prisma } from "./db"
import { broadcastRealtime } from "./realtime"
import { logger } from "./logger"

export async function processTaskReminders() {
  const now = new Date()

  // Find tasks that need a reminder and haven't been sent yet
  const tasks = await prisma.task.findMany({
    where: {
      reminderAt: {
        lte: now,
      },
      reminderSent: false,
      isDone: false,
      deletedAt: null,
    },
    include: {
      owner: true,
      workspace: true,
    },
  })

  if (tasks.length === 0) {
    return 0
  }

  let sentCount = 0

  for (const task of tasks) {
    try {
      // 1. Send real-time notification to the workspace
      // The notification system should handle showing it to the specific user if possible, 
      // but for now we broadcast to the workspace and the client can filter or we can send to a specific user channel if we had one.
      // Based on realtime.ts, we broadcast to workspaceId.
      broadcastRealtime(task.workspaceId, {
        type: "TASK_REMINDER",
        payload: {
          taskId: task.id,
          title: task.title || "Task Reminder",
          description: task.description,
          ownerId: task.ownerId,
        },
      })

      // 2. Mark as sent
      await prisma.task.update({
        where: { id: task.id },
        data: { reminderSent: true },
      })

      sentCount++
      } catch (err) {
        logger.error({ taskId: task.id, err }, "Failed to process reminder for task")
      }
  }

  return sentCount
}
