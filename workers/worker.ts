import "dotenv/config"

import { createWorker } from "../lib/server/queue"
import { APP_EVENTS_QUEUE, type AppEvent, recordTimelineEvent } from "../lib/server/events"
import {
  DELAYED_AUTOMATION_QUEUE,
  TIME_BASED_AUTOMATION_QUEUE,
  handleAutomationsForEvent,
  processDelayedAutomationJob,
  processTimeBasedAutomation,
  type DelayedAutomationJob,
  type TimeBasedAutomationJob,
} from "../lib/server/automations"
import {
  WORKFLOW_EXECUTION_QUEUE,
  handleWorkflowsForEvent,
  processWorkflowResumeJob,
  type WorkflowResumeJob,
} from "../lib/server/services/workflow"
import {
  WEBHOOK_DELIVERY_QUEUE,
  type WebhookDeliveryPayload,
  dispatchWebhooksForEvent,
  deliverWebhook,
  scheduleRetry,
} from "../lib/server/webhooks"
import { OUTBOUND_MESSAGE_QUEUE, processOutboundMessage, type OutboundMessageJob } from "../lib/server/outbound"
import { INBOUND_MESSAGE_QUEUE, processInboundMessage, type InboundMessageJob } from "../lib/server/inbound"
import { logger } from "../lib/server/logger"
import { startOutboxEventWorker, stopOutboxEventWorker } from "../lib/server/outbox-events"
import { PDF_PROCESSING_QUEUE, processPdfProcessingJob, type PdfProcessingJob } from "../lib/server/pdf-processing"
import { startTelegramHealthCheck, stopTelegramHealthCheck } from "../lib/server/telegram-health-check"
import { startTelegramMediaWorker, stopTelegramMediaWorker } from "./telegram-media.worker"
import { startTelegramMonitoringBot, stopTelegramMonitoringBot } from "./telegram-monitoring-bot.worker"
import { startTelegramBridge, stopTelegramBridge } from "../lib/server/telegram-client"
// import { initializeAllClients, startHealthCheck, stopHealthCheck } from "../lib/server/telegram-client"
import { processTaskReminders } from "../lib/server/tasks"
import { purgeOldTrash } from "../lib/server/trash"
import { isDatabasePoolPressureError, recoverPrismaAfterPoolPressure } from "../lib/server/db"
import { syncConnectedZernioInboxes } from "../lib/server/zernio-inbox-sync"
import {
  processSalaryLatePenalties,
  processDailySalaryAccrual,
} from "../lib/server/services/salary-tasks"
import { processLeadSlaMonitor } from "../lib/server/services/lead-sla-monitor.service"
import { drainAllCentralizedUnassignedLeads } from "../lib/server/services/lead-distribution.service"

const worker = createWorker<AppEvent & { [key: string]: unknown }>(APP_EVENTS_QUEUE, async (data) => {
  const event = data as AppEvent
  const skipTimelineRecord = data.skipTimelineRecord === true

  if (!skipTimelineRecord && event.entityType && event.entityId) {
    await recordTimelineEvent({
      workspaceId: event.workspaceId,
      entityType: event.entityType,
      entityId: event.entityId,
      type: event.name,
      payload: event.payload,
    })
  }

  await handleAutomationsForEvent(event)
  await handleWorkflowsForEvent(event)
  await dispatchWebhooksForEvent(event)
})

const inboundWorker = createWorker<InboundMessageJob & { [key: string]: unknown }>(INBOUND_MESSAGE_QUEUE, async (data) => {
  try {
    logger.info({ workspaceId: data.workspaceId }, "[inbound] processing job")
    await processInboundMessage(data as InboundMessageJob)
  } catch (err) {
    logger.error({ err }, "[inbound] job failed")
    throw err
  }
})

const webhookWorker = createWorker<WebhookDeliveryPayload & { [key: string]: unknown }>(WEBHOOK_DELIVERY_QUEUE, async (data) => {
  const delivery = data as WebhookDeliveryPayload
  logger.info({ url: delivery.url, attempt: delivery.attempt, maxAttempts: delivery.maxAttempts }, "[webhooks] delivering")

  const result = await deliverWebhook(delivery)

  if (result.success) {
    logger.info({ url: delivery.url }, "[webhooks] delivered successfully")
    return
  }

  logger.warn({ url: delivery.url, error: result.error }, "[webhooks] delivery failed")
  await scheduleRetry(delivery)
})

const timeBasedWorker = createWorker<TimeBasedAutomationJob>(TIME_BASED_AUTOMATION_QUEUE, async (data) => {
  await processTimeBasedAutomation(data)
})

const delayedAutomationWorker = createWorker<DelayedAutomationJob>(DELAYED_AUTOMATION_QUEUE, async (data) => {
  await processDelayedAutomationJob(data)
})

const workflowExecutionWorker = createWorker<WorkflowResumeJob>(WORKFLOW_EXECUTION_QUEUE, async (data) => {
  await processWorkflowResumeJob(data)
})

const pdfWorker = createWorker<PdfProcessingJob>(PDF_PROCESSING_QUEUE, async (data) => {
  await processPdfProcessingJob(data)
})

// Real-time chiquvchi xabarlar uchun tezroq poll (300ms) – useBlocking: false va pollInterval: 300
const outboundWorker = createWorker<OutboundMessageJob & { [key: string]: unknown }>(
  OUTBOUND_MESSAGE_QUEUE,
  async (data) => {
    try {
      await processOutboundMessage(data as OutboundMessageJob)
    } catch (err) {
      logger.error({ err }, "[outbound] job failed")
      throw err
    }
  },
  { pollInterval: 300, useBlocking: false }
)

worker.start()
inboundWorker.start()
webhookWorker.start()
timeBasedWorker.start()
delayedAutomationWorker.start()
workflowExecutionWorker.start()
pdfWorker.start()
outboundWorker.start()
startOutboxEventWorker()
startTelegramHealthCheck()
startTelegramMediaWorker()
startTelegramMonitoringBot()
void startTelegramBridge()

logger.info({ queue: APP_EVENTS_QUEUE }, "[worker] listening on queue")
logger.info({ queue: INBOUND_MESSAGE_QUEUE }, "[inbound] listening on queue")
logger.info({ queue: WEBHOOK_DELIVERY_QUEUE }, "[webhooks] listening on queue")
logger.info({ queue: OUTBOUND_MESSAGE_QUEUE }, "[outbound] listening on queue")
logger.info({ queue: TIME_BASED_AUTOMATION_QUEUE }, "[automation-time-based] listening on queue")
logger.info({ queue: DELAYED_AUTOMATION_QUEUE }, "[automation-delayed] listening on queue")
logger.info({ queue: WORKFLOW_EXECUTION_QUEUE }, "[workflow-executions] listening on queue")
logger.info({ queue: PDF_PROCESSING_QUEUE }, "[pdf-processing] listening on queue")
logger.info("[outbox] Event worker attached to worker runtime")
logger.info("[telegram] Health check started via worker")
logger.info("[telegram-media] Worker started via worker runtime")
logger.info("[monitoring-bot] Worker started via worker runtime")

let taskReminderRunning = false
let taskReminderBackoffUntilMs = 0
let taskReminderBackoffMs = 0
const TASK_REMINDER_MAX_BACKOFF_MS = 10 * 60 * 1000
let trashPurgeRunning = false
let zernioInboxSyncRunning = false
let zernioInboxBackoffUntilMs = 0
let zernioInboxBackoffMs = 0
const ZERNIO_INBOX_MAX_BACKOFF_MS = 10 * 60 * 1000
let leadDistributionDrainRunning = false

// Telegram clients are now handled by the bridge/microservice
// initializeAllClients()
//   .then(() => {
//     console.log("[telegram] Telegram clients initialized")
//     startHealthCheck(60000)
//     console.log("[telegram] Health check started (60s interval)")
//   })
//   .catch((err: Error) => console.error("[telegram] Failed to initialize clients:", err))

setInterval(async () => {
  const now = Date.now()
  if (zernioInboxSyncRunning || zernioInboxBackoffUntilMs > now) {
    return
  }

  zernioInboxSyncRunning = true
  try {
    const result = await syncConnectedZernioInboxes({
      limitAccounts: 20,
      conversationLimit: 50,
      messageLimit: 100,
    })
    if (result.rateLimited) {
      zernioInboxBackoffMs = Math.min(
        zernioInboxBackoffMs > 0 ? zernioInboxBackoffMs * 2 : 60_000,
        ZERNIO_INBOX_MAX_BACKOFF_MS
      )
      zernioInboxBackoffUntilMs = Date.now() + zernioInboxBackoffMs
      logger.warn({ ...result, backoffMs: zernioInboxBackoffMs }, "[zernio] inbox sync rate limited")
      return
    }

    zernioInboxBackoffMs = 0
    if (result.accounts > 0 || result.errors.length > 0) {
      logger.info(result, "[zernio] inbox sync completed")
    }
  } catch (err) {
    zernioInboxBackoffMs = Math.min(
      zernioInboxBackoffMs > 0 ? zernioInboxBackoffMs * 2 : 60_000,
      ZERNIO_INBOX_MAX_BACKOFF_MS
    )
    zernioInboxBackoffUntilMs = Date.now() + zernioInboxBackoffMs
    logger.warn({ err, backoffMs: zernioInboxBackoffMs }, "[zernio] inbox sync skipped after failure")
  } finally {
    zernioInboxSyncRunning = false
  }
}, 30 * 1000)

setInterval(async () => {
  const now = Date.now()
  if (taskReminderRunning || taskReminderBackoffUntilMs > now) {
    return
  }

  taskReminderRunning = true
  try {
    const count = await processTaskReminders()
    taskReminderBackoffMs = 0
    if (count > 0) {
      logger.info({ count }, "[tasks] Processed task reminders")
    }
  } catch (err) {
    if (err instanceof Error && isDatabasePoolPressureError(err)) {
      taskReminderBackoffMs = Math.min(
        taskReminderBackoffMs > 0 ? taskReminderBackoffMs * 2 : 60_000,
        TASK_REMINDER_MAX_BACKOFF_MS
      )
      taskReminderBackoffUntilMs = Date.now() + taskReminderBackoffMs
      await recoverPrismaAfterPoolPressure("task-reminders")
      logger.warn({ err, backoffMs: taskReminderBackoffMs }, "[tasks] Skipped reminders after database pool pressure")
      return
    }
    logger.error({ err }, "[tasks] Failed to process task reminders")
  } finally {
    taskReminderRunning = false
  }
}, 60 * 1000)

setInterval(async () => {
  if (trashPurgeRunning) return
  trashPurgeRunning = true
  try {
    const count = await purgeOldTrash()
    if (count > 0) {
      logger.info({ count }, "[cleanup] Purged old trash items")
    }
  } catch (err) {
    if (err instanceof Error && isDatabasePoolPressureError(err)) {
      await recoverPrismaAfterPoolPressure("trash-purge")
      logger.warn({ err }, "[cleanup] Skipped trash purge after database pool pressure")
      return
    }
    logger.error({ err }, "[cleanup] Failed to purge old trash")
  } finally {
    trashPurgeRunning = false
  }
}, 24 * 60 * 60 * 1000)

setInterval(async () => {
  if (leadDistributionDrainRunning) return
  leadDistributionDrainRunning = true
  try {
    const result = await drainAllCentralizedUnassignedLeads({
      workspaceLimit: 100,
      leadLimitPerWorkspace: 50,
      source: "worker_interval",
    })
    if (result.assigned > 0) {
      logger.info(result, "[lead-distribution] Worker backlog drain assigned leads")
    }
  } catch (err) {
    if (err instanceof Error && isDatabasePoolPressureError(err)) {
      await recoverPrismaAfterPoolPressure("lead-distribution-drain")
      logger.warn({ err }, "[lead-distribution] Worker backlog drain skipped after database pool pressure")
      return
    }
    logger.warn({ err }, "[lead-distribution] Worker backlog drain failed")
  } finally {
    leadDistributionDrainRunning = false
  }
}, 60 * 1000)

// ============================================
// Salary tasks: kechikish tekshiruvi + kunlik accrual
// ============================================
let salaryLateRunning = false
let salaryAccrualRunning = false

setInterval(async () => {
  if (salaryLateRunning) return
  salaryLateRunning = true
  try {
    await processSalaryLatePenalties()
  } catch (err) {
    if (err instanceof Error && isDatabasePoolPressureError(err)) {
      await recoverPrismaAfterPoolPressure("salary-late-check")
      return
    }
    logger.error({ err }, "[salary] Late penalty check failed")
  } finally {
    salaryLateRunning = false
  }
}, 5 * 60 * 1000) // har 5 daqiqada

// ============================================
// Lead SLA monitor: Yangi lid 2h, Bog'lanib 168h, O'ylab 480h auto-close
// ============================================
let leadSlaMonitorRunning = false
setInterval(async () => {
  if (leadSlaMonitorRunning) return
  leadSlaMonitorRunning = true
  try {
    await processLeadSlaMonitor()
  } catch (err) {
    if (err instanceof Error && isDatabasePoolPressureError(err)) {
      await recoverPrismaAfterPoolPressure("lead-sla-monitor")
      return
    }
    logger.error({ err }, "[lead-sla] monitor failed")
  } finally {
    leadSlaMonitorRunning = false
  }
}, 5 * 60 * 1000) // har 5 daqiqada

setInterval(async () => {
  if (salaryAccrualRunning) return
  // Faqat 22:00–23:59 UTC oralig'ida ishlatamiz — kun yakunida bir marta
  const now = new Date()
  if (now.getUTCHours() < 22) return
  salaryAccrualRunning = true
  try {
    await processDailySalaryAccrual(now)
  } catch (err) {
    if (err instanceof Error && isDatabasePoolPressureError(err)) {
      await recoverPrismaAfterPoolPressure("salary-daily-accrual")
      return
    }
    logger.error({ err }, "[salary] Daily accrual failed")
  } finally {
    salaryAccrualRunning = false
  }
}, 30 * 60 * 1000) // har 30 daqiqada (22:00 dan boshlab)

async function shutdown() {
  await stopTelegramBridge().catch(() => {})
  await stopTelegramHealthCheck().catch(() => {})
  stopOutboxEventWorker()
  stopTelegramMediaWorker()
  stopTelegramMonitoringBot()
  await Promise.allSettled([
    worker.close(),
    inboundWorker.close(),
    webhookWorker.close(),
    timeBasedWorker.close(),
    delayedAutomationWorker.close(),
    workflowExecutionWorker.close(),
    pdfWorker.close(),
    outboundWorker.close(),
  ])
  process.exit(0)
}

process.on("SIGINT", shutdown)
process.on("SIGTERM", shutdown)
