import { NextRequest, NextResponse } from "next/server"
import { processQueueOnce, requeueTimedOutProcessingJobs } from "@/lib/server/queue"
import { logger } from "@/lib/server/logger"
import { sendEmail } from "@/lib/server/email"
import { verifyCronAuth } from "@/lib/server/cron-auth"
import { prisma } from "@/lib/server/db"
import { uploadFile } from "@/lib/server/storage"
import { redis } from "@/lib/server/redis"
import { processOutboundMessage } from "@/lib/server/outbound"
import { PDF_PROCESSING_QUEUE, processPdfProcessingJob } from "@/lib/server/pdf-processing"
import { deliverWebhook, type WebhookDeliveryPayload } from "@/lib/server/webhooks"

const TELEGRAM_REDIS_PREFIX = process.env.TELEGRAM_REDIS_PREFIX ?? ""
const withTelegramPrefix = (key: string) => `${TELEGRAM_REDIS_PREFIX}${key}`
const telegramChannels = {
  downloadMedia: withTelegramPrefix("telegram:download-media"),
  mediaResponse: (requestId: string) => withTelegramPrefix(`telegram:media-response:${requestId}`),
}

export const runtime = "nodejs"
export const maxDuration = 60

async function processEmail(data: {
  to: string
  subject: string
  html: string
}) {
  await sendEmail({
    to: data.to,
    subject: data.subject,
    html: data.html,
  })
}

async function processWebhook(data: {
  url: string
  payload?: WebhookDeliveryPayload["event"]["payload"]
  headers?: Record<string, string>
  secret?: string
  workspaceId?: string
  entityId?: string
  eventName?: string
}) {
  const result = await deliverWebhook({
    subscriptionId: "legacy-webhook-queue",
    url: data.url,
    secret: data.secret,
    headers: data.headers,
    event: {
      name: data.eventName ?? "legacy.webhook",
      workspaceId: data.workspaceId ?? "legacy",
      entityId: data.entityId,
      payload: data.payload,
      timestamp: new Date().toISOString(),
    },
    attempt: 1,
    maxAttempts: 1,
  })

  if (!result.success) {
    throw new Error(result.error ?? `Webhook failed: ${result.status ?? "unknown"}`)
  }
}

async function processAutomation(data: {
  ruleId: string
  workspaceId: string
  entityType: string
  entityId: string
  trigger: string
  payload: Record<string, unknown>
}) {
  logger.info({ ruleId: data.ruleId, entityId: data.entityId }, "Processing automation job")
}

async function processTelegramMedia(data: {
  channelAccountId: string
  workspaceId: string
  conversationId: string
  messageId: string
  fileId: string
  fileName: string
  mediaType: string
}) {
  const requestId = `media-${Date.now()}-${Math.random().toString(36).slice(2)}`
  
  await redis.publish(telegramChannels.downloadMedia, JSON.stringify({
    channelAccountId: data.channelAccountId,
    workspaceId: data.workspaceId,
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
        url?: string
        buffer?: string
        fileName?: string
        mimeType?: string
        fileSize?: number
        error?: string
      }
      
      const result = JSON.parse(response) as MediaResponse
      await redis.del(telegramChannels.mediaResponse(requestId))
      
      if (!result.success) {
        throw new Error(result.error || "Failed to download media")
      }
      
      if (result.url) {
        await prisma.message.update({
          where: { id: data.messageId },
          data: { mediaUrl: result.url },
        })
        
        logger.info({ messageId: data.messageId, url: result.url }, "Telegram media processed")
        return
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
        
        logger.info({ messageId: data.messageId, fileName }, "Telegram media processed")
        return
      }

      throw new Error("Telegram media response missing url or buffer")
    }
    
    await new Promise(resolve => setTimeout(resolve, 500))
  }
  
  throw new Error("Telegram media download timeout")
}

export async function GET(req: NextRequest) {
  const authError = verifyCronAuth(req)
  if (authError) return authError

  const results = {
    email: 0,
    webhook: 0,
    automation: 0,
    telegramMedia: 0,
    pdf: 0,
    outbound: 0,
    recovered: {
      outbound: 0,
      email: 0,
      webhook: 0,
      automation: 0,
      telegramMedia: 0,
      pdf: 0,
    },
    errors: [] as string[],
  }

  // Chiquvchi xabarlar (Telegram/WhatsApp/...) – worker ishlamasa ham cron orqali ishlanadi
  try {
    results.recovered.outbound = await requeueTimedOutProcessingJobs("outbound-messages")
    results.outbound = await processQueueOnce(
      "outbound-messages",
      processOutboundMessage,
      10
    )
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error"
    results.errors.push(`outbound: ${msg}`)
    logger.error({ err }, "Failed to process outbound-messages queue")
  }

  try {
    results.recovered.email = await requeueTimedOutProcessingJobs("email")
    results.email = await processQueueOnce("email", processEmail, 10)
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error"
    results.errors.push(`email: ${msg}`)
    logger.error({ err }, "Failed to process email queue")
  }

  try {
    results.recovered.webhook = await requeueTimedOutProcessingJobs("webhook")
    results.webhook = await processQueueOnce("webhook", processWebhook, 10)
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error"
    results.errors.push(`webhook: ${msg}`)
    logger.error({ err }, "Failed to process webhook queue")
  }

  try {
    results.recovered.automation = await requeueTimedOutProcessingJobs("automation")
    results.automation = await processQueueOnce("automation", processAutomation, 5)
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error"
    results.errors.push(`automation: ${msg}`)
    logger.error({ err }, "Failed to process automation queue")
  }

  try {
    results.recovered.telegramMedia = await requeueTimedOutProcessingJobs("telegram-media")
    results.telegramMedia = await processQueueOnce("telegram-media", processTelegramMedia, 5)
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error"
    results.errors.push(`telegram-media: ${msg}`)
    logger.error({ err }, "Failed to process telegram media queue")
  }

  try {
    results.recovered.pdf = await requeueTimedOutProcessingJobs(PDF_PROCESSING_QUEUE)
    results.pdf = await processQueueOnce(
      PDF_PROCESSING_QUEUE,
      processPdfProcessingJob,
      3,
    )
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error"
    results.errors.push(`pdf-processing: ${msg}`)
    logger.error({ err }, "Failed to process pdf-processing queue")
  }

  const totalProcessed =
    results.email +
    results.webhook +
    results.automation +
    results.telegramMedia +
    results.pdf +
    results.outbound
  
  logger.info({ results }, "Queue processing completed")

  return NextResponse.json({
    success: true,
    processed: totalProcessed,
    details: results,
    timestamp: new Date().toISOString(),
  })
}

export async function POST(req: NextRequest) {
  return GET(req)
}
