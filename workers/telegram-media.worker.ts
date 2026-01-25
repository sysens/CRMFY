import { createWorker } from "@/lib/server/queue"
import { logger } from "@/lib/server/logger"
import { redis } from "@/lib/server/redis"
import { prisma } from "@/lib/server/db"
import { uploadFile } from "@/lib/server/storage"

const TELEGRAM_REDIS_PREFIX = process.env.TELEGRAM_REDIS_PREFIX ?? ""
const withTelegramPrefix = (key: string) => `${TELEGRAM_REDIS_PREFIX}${key}`
const telegramChannels = {
  downloadMedia: withTelegramPrefix("telegram:download-media"),
  mediaResponse: (requestId: string) => withTelegramPrefix(`telegram:media-response:${requestId}`),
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
            fileId: data.fileId,
            requestId,
          }))

          const timeout = 30000
          const startTime = Date.now()
          
          while (Date.now() - startTime < timeout) {
            const response = await redis.get(telegramChannels.mediaResponse(requestId))
            if (response && typeof response === "string") {
              interface MediaResponse {
                success: boolean
                buffer?: string
                fileName?: string
                mimeType?: string
                error?: string
              }
              
              const result = JSON.parse(response) as MediaResponse
              await redis.del(telegramChannels.mediaResponse(requestId))
              
              if (!result.success) {
                throw new Error(result.error || "Failed to download media")
              }
              
              if (result.buffer) {
                const buffer = Buffer.from(result.buffer, "base64")
                const fileName = result.fileName || data.fileName
                const mediaType = result.mimeType || data.mediaType
                const publicUrl = await uploadFile(buffer, fileName, mediaType)
                
                await prisma.message.update({
                  where: { id: data.messageId },
                  data: { mediaUrl: publicUrl },
                })
                
                logger.info({ messageId: data.messageId, fileName: data.fileName }, "Telegram media processed successfully")
                return
              }
            }
            
            await new Promise(resolve => setTimeout(resolve, 500))
          }
          
          throw new Error("Telegram media download timeout")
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
