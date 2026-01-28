import { createWorker } from "@/lib/server/queue"
import { logger } from "@/lib/server/logger"
import { redis } from "@/lib/server/redis"
import { prisma } from "@/lib/server/db"
import { waitForMediaResponse } from "@/lib/server/telegram-media-handler"

const TELEGRAM_REDIS_PREFIX = process.env.TELEGRAM_REDIS_PREFIX ?? ""
const withTelegramPrefix = (key: string) => `${TELEGRAM_REDIS_PREFIX}${key}`
const telegramChannels = {
  downloadMedia: withTelegramPrefix("telegram:download-media"),
}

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
        try {
          logger.info({ data }, "Processing telegram media via MTProto")
          
          const requestId = `media-${Date.now()}-${Math.random().toString(36).slice(2)}`

          await redis.publish(telegramChannels.downloadMedia, JSON.stringify({
            channelAccountId: data.channelAccountId,
            workspaceId: data.workspaceId,
            fileId: data.fileId,
            requestId,
          }))

          const result = await waitForMediaResponse(requestId, 30000)

          if (!result.success) {
            throw new Error(result.error || "Failed to download media")
          }
          
          if (result.url) {
            await prisma.message.update({
              where: { id: data.messageId },
              data: { mediaUrl: result.url },
            })
            
            logger.info({ messageId: data.messageId, url: result.url }, "Telegram media processed successfully")
            return
          }

          throw new Error("Telegram media response missing url")
        } catch (error) {
          logger.error({ err: error, data }, "Failed to process telegram media")
          throw error
        }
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
