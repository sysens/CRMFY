import { NextRequest, NextResponse } from "next/server"
import { processQueueOnce, requeueTimedOutProcessingJobs } from "@/lib/server/queue"
import { logger } from "@/lib/server/logger"
import { sendEmail } from "@/lib/server/email"
import { verifyCronAuth } from "@/lib/server/cron-auth"
import { processOutboundMessage } from "@/lib/server/outbound"
import { PDF_PROCESSING_QUEUE, processPdfProcessingJob } from "@/lib/server/pdf-processing"
import { deliverWebhook, type WebhookDeliveryPayload } from "@/lib/server/webhooks"
import {
  processTelegramMediaJob,
  TELEGRAM_MEDIA_PROCESSING_TIMEOUT_MS,
} from "@/lib/server/telegram-media-job"

export const runtime = "nodejs"
export const maxDuration = 240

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
    results.recovered.telegramMedia = await requeueTimedOutProcessingJobs(
      "telegram-media",
      TELEGRAM_MEDIA_PROCESSING_TIMEOUT_MS
    )
    results.telegramMedia = await processQueueOnce(
      "telegram-media",
      processTelegramMediaJob,
      5,
      TELEGRAM_MEDIA_PROCESSING_TIMEOUT_MS
    )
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
