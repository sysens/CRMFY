import { NextRequest, NextResponse } from "next/server"
import {
  processQueueOnce,
  promoteDueDelayedJobs,
  requeueTimedOutProcessingJobs,
} from "@/lib/server/queue"
import { logger } from "@/lib/server/logger"
import { sendEmail } from "@/lib/server/email"
import { verifyCronAuth } from "@/lib/server/cron-auth"
import { processOutboxEventsOnce, type OutboxProcessResult } from "@/lib/server/outbox-events"
import { processOutboundMessage } from "@/lib/server/outbound"
import { processInboundMessage } from "@/lib/server/inbound"
import { syncConnectedZernioInboxes } from "@/lib/server/zernio-inbox-sync"
import { processSmsBroadcastJob, SMS_BROADCAST_QUEUE } from "@/lib/server/sms-broadcast"
import { processStoredFileCleanupJob, STORED_FILE_CLEANUP_QUEUE } from "@/lib/server/stored-file-cleanup"
import { processSipRecordingJob, SIP_RECORDING_QUEUE } from "@/lib/server/telephony/sip-recording"
import { processPendingUtelRecordings } from "@/lib/server/utel/webhook-handler"
import { processUtelWebhookRetryJob, UTEL_WEBHOOK_RETRY_QUEUE } from "@/lib/server/utel/webhook-retry"
import { deliverWebhook, WEBHOOK_DELIVERY_QUEUE, type WebhookDeliveryPayload } from "@/lib/server/webhooks"
import { APP_EVENTS_QUEUE } from "@/lib/server/events"
import { DELAYED_AUTOMATION_QUEUE } from "@/lib/server/automations/types"
import { WORKFLOW_EXECUTION_QUEUE } from "@/lib/server/services/workflow/workflow.types"
import { QueueConfigValues } from "@/lib/constants"
import {
  processTelegramMediaJob,
  TELEGRAM_MEDIA_PROCESSING_TIMEOUT_MS,
} from "@/lib/server/telegram-media-job"

export const runtime = "nodejs"
export const maxDuration = 240

/**
 * Queues consumed only by the long-running worker process. The cron route does not run
 * their processors, but it promotes their due delayed jobs (time-based automations,
 * wait_delay continuations, workflow wait nodes, webhook retries, job retries with backoff)
 * so they become runnable even if the worker's own promotion lags.
 */
const WORKER_ONLY_DELAYED_QUEUES = [
  APP_EVENTS_QUEUE,
  QueueConfigValues.TIME_BASED_AUTOMATION_QUEUE,
  DELAYED_AUTOMATION_QUEUE,
  WORKFLOW_EXECUTION_QUEUE,
  WEBHOOK_DELIVERY_QUEUE,
] as const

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

function emptyOutboxProcessResult(): OutboxProcessResult {
  return {
    recovered: 0,
    processed: 0,
    retried: 0,
    failed: 0,
    skipped: 0,
  }
}

export async function GET(req: NextRequest) {
  const authError = verifyCronAuth(req)
  if (authError) return authError

  const results = {
    email: 0,
    webhook: 0,
    automation: 0,
    telegramMedia: 0,
    smsBroadcast: 0,
    sipRecordings: 0,
    storedFileCleanups: 0,
    utelWebhookRetries: 0,
    utelRecordings: 0,
    outbound: 0,
    inbound: 0,
    outboxEvents: emptyOutboxProcessResult(),
    zernioInbox: {
      accounts: 0,
      conversations: 0,
      messages: 0,
    },
    promotedDelayed: 0,
    recovered: {
      outbound: 0,
      inbound: 0,
      email: 0,
      webhook: 0,
      automation: 0,
      telegramMedia: 0,
    },
    errors: [] as string[],
  }

  for (const queueName of WORKER_ONLY_DELAYED_QUEUES) {
    try {
      results.promotedDelayed += await promoteDueDelayedJobs(queueName, 500)
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unknown error"
      results.errors.push(`delayed-promotion:${queueName}: ${msg}`)
      logger.error({ err, queue: queueName }, "Failed to promote delayed jobs")
    }
  }

  try {
    results.outboxEvents = await processOutboxEventsOnce({ limit: 25 })
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error"
    results.errors.push(`outbox-events: ${msg}`)
    logger.error({ err }, "Failed to process outbox events")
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
    results.recovered.inbound = await requeueTimedOutProcessingJobs("inbound-messages")
    results.inbound = await processQueueOnce(
      "inbound-messages",
      async (job: Parameters<typeof processInboundMessage>[0]) => {
        await processInboundMessage(job)
      },
      10
    )
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error"
    results.errors.push(`inbound: ${msg}`)
    logger.error({ err }, "Failed to process inbound-messages queue")
  }

  try {
    const syncResult = await syncConnectedZernioInboxes({
      limitAccounts: 20,
      conversationLimit: 50,
      messageLimit: 100,
    })
    results.zernioInbox = {
      accounts: syncResult.accounts,
      conversations: syncResult.conversations,
      messages: syncResult.messages,
    }
    for (const error of syncResult.errors) {
      results.errors.push(`zernio-inbox: ${error}`)
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error"
    results.errors.push(`zernio-inbox: ${msg}`)
    logger.error({ err }, "Failed to sync Zernio inboxes")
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
    results.smsBroadcast = await processQueueOnce(SMS_BROADCAST_QUEUE, processSmsBroadcastJob, 2)
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error"
    results.errors.push(`sms-broadcast: ${msg}`)
    logger.error({ err }, "Failed to process sms-broadcast queue")
  }

  try {
    results.utelWebhookRetries = await processQueueOnce(UTEL_WEBHOOK_RETRY_QUEUE, processUtelWebhookRetryJob, 20)
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error"
    results.errors.push(`utel-webhook-retry: ${msg}`)
    logger.error({ err }, "Failed to process utel-webhook-retry queue")
  }

  try {
    results.sipRecordings =await processQueueOnce(SIP_RECORDING_QUEUE, processSipRecordingJob, 3)
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error"
    results.errors.push(`sip-recording: ${msg}`)
    logger.error({ err }, "Failed to process sip-recording queue")
  }

  try {
    results.storedFileCleanups = await processQueueOnce(STORED_FILE_CLEANUP_QUEUE, processStoredFileCleanupJob, 3)
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error"
    results.errors.push(`stored-file-cleanup: ${msg}`)
    logger.error({ err }, "Failed to process stored-file-cleanup queue")
  }

  try {
    results.utelRecordings = await processPendingUtelRecordings()
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error"
    results.errors.push(`utel-recordings: ${msg}`)
    logger.error({ err }, "Failed to process pending Utel recordings")
  }

  const totalProcessed =
    results.email +
    results.webhook +
    results.automation +
    results.telegramMedia +
    results.smsBroadcast +
    results.sipRecordings +
    results.utelWebhookRetries +
    results.utelRecordings +
    results.outbound +
    results.inbound +
    results.outboxEvents.processed +
    results.zernioInbox.messages
  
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
