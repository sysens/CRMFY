import { prisma } from "./db"
import { logger } from "./logger"
import { redis } from "./redis"
import {
  acquireTelegramMediaDownloadLock,
  cacheTelegramMediaResponse,
  getCachedTelegramMediaResponse,
  releaseTelegramMediaDownloadLock,
  TELEGRAM_MEDIA_PROCESSING_TIMEOUT_MS,
  TELEGRAM_MEDIA_WAIT_TIMEOUT_MS,
  waitForCachedTelegramMediaResponse,
  waitForMediaResponse,
} from "./telegram-media-handler"

const TELEGRAM_REDIS_PREFIX = process.env.TELEGRAM_REDIS_PREFIX ?? ""
const withTelegramPrefix = (key: string) => `${TELEGRAM_REDIS_PREFIX}${key}`
const telegramChannels = {
  downloadMedia: withTelegramPrefix("telegram:download-media"),
}

export { TELEGRAM_MEDIA_PROCESSING_TIMEOUT_MS, TELEGRAM_MEDIA_WAIT_TIMEOUT_MS }

const NON_RETRYABLE_MEDIA_CODES = new Set(["FILE_REFERENCE_EXPIRED", "FILE_TOO_LARGE"])

function isNonRetryableMediaResponse(result: { success: boolean; code?: string; error?: string }): boolean {
  if (result.success) return false
  if (result.code && NON_RETRYABLE_MEDIA_CODES.has(result.code)) return true
  return Boolean(result.error?.includes("Fayl havolasi eskirgan"))
}

export type TelegramMediaJobData = {
  channelAccountId: string
  workspaceId: string
  conversationId: string
  messageId: string
  fileId: string
  fileName: string
  mediaType: string
  /** Optional provider file size (bytes); telegram-service rejects oversized files before downloading. */
  fileSize?: number
}

export async function processTelegramMediaJob(data: TelegramMediaJobData): Promise<void> {
  logger.info({ data }, "Processing telegram media via MTProto")

  const cached = await getCachedTelegramMediaResponse(data.channelAccountId, data.fileId)
  if (cached?.url) {
    await updateMessageMediaUrl(data, cached.url)
    logger.info({ messageId: data.messageId }, "Telegram media reused from cache")
    return
  }

  const requestId = `media-${Date.now()}-${Math.random().toString(36).slice(2)}`
  const lockAcquired = await acquireTelegramMediaDownloadLock(
    data.channelAccountId,
    data.fileId,
    requestId
  )

  if (!lockAcquired) {
    const sharedResult = await waitForCachedTelegramMediaResponse(
      data.channelAccountId,
      data.fileId,
      TELEGRAM_MEDIA_WAIT_TIMEOUT_MS
    )

    if (sharedResult?.url) {
      await updateMessageMediaUrl(data, sharedResult.url)
      logger.info({ messageId: data.messageId }, "Telegram media reused from in-flight download")
      return
    }

    throw new Error("Telegram media download is still in progress")
  }

  let releaseLock = true
  try {
    await redis.publish(
      telegramChannels.downloadMedia,
      JSON.stringify({
        channelAccountId: data.channelAccountId,
        workspaceId: data.workspaceId,
        fileId: data.fileId,
        requestId,
        fileName: data.fileName,
        mediaType: data.mediaType,
        ...(typeof data.fileSize === "number" ? { fileSize: data.fileSize } : {}),
      })
    )

    const result = await waitForMediaResponse(requestId, TELEGRAM_MEDIA_WAIT_TIMEOUT_MS)
    await cacheTelegramMediaResponse(data.channelAccountId, data.fileId, result)

    if (!result.success) {
      if (isNonRetryableMediaResponse(result)) {
        logger.warn(
          {
            messageId: data.messageId,
            fileId: data.fileId,
            code: result.code,
            error: result.error,
          },
          "Telegram media download skipped (non-retryable: expired file reference or file too large)"
        )
        return
      }

      throw new Error(result.error || "Failed to download media")
    }

    if (!result.url) {
      throw new Error("Telegram media response missing url")
    }

    await updateMessageMediaUrl(data, result.url)
    logger.info({ messageId: data.messageId, url: result.url }, "Telegram media processed successfully")
  } catch (error) {
    if (error instanceof Error && error.message === "Media download timed out") {
      // The telegram-service operation can still complete after the caller timeout.
      // Keep the lock until TTL so retries wait for the media-url cache instead of duplicating R2 uploads.
      releaseLock = false
    }
    throw error
  } finally {
    if (releaseLock) {
      await releaseTelegramMediaDownloadLock(data.channelAccountId, data.fileId, requestId)
    }
  }
}

async function updateMessageMediaUrl(data: TelegramMediaJobData, mediaUrl: string): Promise<void> {
  await prisma.message.updateMany({
    where: {
      id: data.messageId,
      workspaceId: data.workspaceId,
    },
    data: { mediaUrl },
  })
}
