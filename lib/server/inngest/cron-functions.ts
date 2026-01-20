import { inngest } from "./client"
import { processTaskReminders } from "../tasks"
import { purgeOldTrash } from "../trash"
import { logger } from "../logger"

// Task reminders - har daqiqada
export const taskRemindersJob = inngest.createFunction(
  { 
    id: "task-reminders",
    retries: 2,
  },
  { cron: "* * * * *" }, // Har daqiqada
  async ({ step }) => {
    const count = await step.run("process-reminders", async () => {
      return await processTaskReminders()
    })

    logger.info({ count }, "Task reminders processed")
    return { processed: count }
  }
)

// Trash cleanup - har kuni
export const trashCleanupJob = inngest.createFunction(
  { 
    id: "trash-cleanup",
    retries: 1,
  },
  { cron: "0 2 * * *" }, // Har kuni soat 2:00 da
  async ({ step }) => {
    const count = await step.run("purge-trash", async () => {
      return await purgeOldTrash()
    })

    logger.info({ count }, "Trash items purged")
    return { purged: count }
  }
)

export const cronFunctions = [
  taskRemindersJob,
  trashCleanupJob,
]
