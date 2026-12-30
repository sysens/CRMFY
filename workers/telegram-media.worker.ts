import { createWorker } from "@/lib/server/queue"
import { logger } from "@/lib/server/logger"
import {
  processTelegramMediaJob,
  TELEGRAM_MEDIA_PROCESSING_TIMEOUT_MS,
  type TelegramMediaJobData,
} from "@/lib/server/telegram-media-job"

export type { TelegramMediaJobData }

let workerInstance: ReturnType<typeof createWorker<TelegramMediaJobData>> | null = null

export function getTelegramMediaWorker() {
  if (!workerInstance) {
    workerInstance = createWorker<TelegramMediaJobData>(
      "telegram-media",
      async (data) => {
        try {
          await processTelegramMediaJob(data)
        } catch (error) {
          logger.error({ err: error, data }, "Failed to process telegram media")
          throw error
        }
      },
      { pollInterval: 2000, batchSize: 3, processingTimeoutMs: TELEGRAM_MEDIA_PROCESSING_TIMEOUT_MS }
    )
  }
  return workerInstance
}

export function startTelegramMediaWorker() {
  const worker = getTelegramMediaWorker()
  if (!worker.isRunning()) {
    worker.start()
    logger.info("[telegram-media] Worker started")
  }
  return worker
}

export async function stopTelegramMediaWorker(): Promise<void> {
  if (workerInstance) {
    await workerInstance.close()
    logger.info("[telegram-media] Worker stopped")
  }
}
