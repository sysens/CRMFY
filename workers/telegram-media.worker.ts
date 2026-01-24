import { createWorker } from "@/lib/server/queue"
import { logger } from "@/lib/server/logger"

export type TelegramMediaJobData = {
  channelAccountId: string
  workspaceId: string
  conversationId: string
  messageId: string
  fileId: string
  fileName: string
  mediaType: string
}

let workerInstance: ReturnType<typeof createWorker<TelegramMediaJobData>> | null = null

export function getTelegramMediaWorker() {
  if (!workerInstance) {
    workerInstance = createWorker<TelegramMediaJobData>(
      "telegram-media",
      async (data) => {
        logger.info({ data }, "Processing telegram media (bot token removed)")
      },
      { pollInterval: 2000, batchSize: 3 }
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

export function stopTelegramMediaWorker() {
  if (workerInstance) {
    workerInstance.stop()
    logger.info("[telegram-media] Worker stopped")
  }
}
