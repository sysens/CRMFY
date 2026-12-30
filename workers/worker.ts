import "dotenv/config"

import { randomUUID } from "node:crypto"

import { createWorker, JobDeferredError } from "../lib/server/queue"
import { redis } from "../lib/server/redis"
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
import { SMS_BROADCAST_QUEUE, processSmsBroadcastJob, type SmsBroadcastJob } from "../lib/server/sms-broadcast"
import { SIP_RECORDING_QUEUE, processSipRecordingJob, type SipRecordingJob } from "../lib/server/telephony/sip-recording"
import {
  UTEL_WEBHOOK_RETRY_QUEUE,
  processUtelWebhookRetryJob,
  type UtelWebhookRetryJob,
} from "../lib/server/utel/webhook-retry"
import { startTelegramHealthCheck, stopTelegramHealthCheck } from "../lib/server/telegram-health-check"
import { startTelegramMediaWorker, stopTelegramMediaWorker } from "./telegram-media.worker"
import { startTelegramMonitoringBot, stopTelegramMonitoringBot } from "./telegram-monitoring-bot.worker"
import {
  handleIncomingTelegramMessage,
  startTelegramBridge,
  stopTelegramBridge,
  type IncomingTelegramMessage,
} from "../lib/server/telegram-client"
import { TELEGRAM_INCOMING_RETRY_QUEUE } from "../lib/server/telegram/bridge/subscriber"
import {
  WHATSAPP_INCOMING_RETRY_QUEUE,
  saveWhatsAppWebMessage,
  type WhatsAppWebMessageInput,
} from "../lib/server/whatsapp-client"
// import { initializeAllClients, startHealthCheck, stopHealthCheck } from "../lib/server/telegram-client"
import { processTaskReminders } from "../lib/server/tasks"
import { purgeOldTrash } from "../lib/server/trash"
import {
  STORED_FILE_CLEANUP_QUEUE,
  processStoredFileCleanupJob,
  type StoredFileCleanupJob,
} from "../lib/server/stored-file-cleanup"
import { isDatabasePoolPressureError, prisma, recoverPrismaAfterPoolPressure } from "../lib/server/db"
import { syncConnectedZernioInboxes } from "../lib/server/zernio-inbox-sync"
import {
  processSalaryLatePenalties,
  processDailySalaryAccrual,
} from "../lib/server/services/salary-tasks"
import { processApproachingDeadlines } from "../lib/server/services/deadline-monitor.service"
import { processLeadSlaMonitor } from "../lib/server/services/lead-sla-monitor.service"
import { presenceService } from "../lib/server/services/presence"
import { drainAllCentralizedUnassignedLeads } from "../lib/server/services/lead-distribution.service"

// ============================================
// Process-level safety net: a worker in an unknown state after an uncaught exception /
// unhandled rejection must not keep consuming jobs. lib/server/logger.ts registers the
// process handlers; for the "worker" role they log fatal, flush alerts and exit(1) so the
// supervisor restarts the process (expected Telegram background timeouts are ignored).
// ============================================
if (!process.env.CRMFY_PROCESS_ROLE?.trim()) {
  process.env.CRMFY_PROCESS_ROLE = "worker"
}

// ============================================
// Scheduler locks: several worker replicas may run; each periodic task must run on only one.
// ============================================
const RELEASE_SCHEDULER_LOCK_SCRIPT =
  "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end"

let isShuttingDown = false
/** Periodic tasks that are running now; shutdown waits for them so that they release their locks. */
const schedulerRuns = new Set<Promise<boolean>>()

async function runWithSchedulerLock(
  name: string,
  ttlMs: number,
  task: () => Promise<void>
): Promise<boolean> {
  if (isShuttingDown) return false

  const run = executeWithSchedulerLock(name, ttlMs, task)
  schedulerRuns.add(run)
  try {
    return await run
  } finally {
    schedulerRuns.delete(run)
  }
}

async function executeWithSchedulerLock(
  name: string,
  ttlMs: number,
  task: () => Promise<void>
): Promise<boolean> {
  const key = `scheduler:lock:${name}`
  const token = randomUUID()
  let acquired = false
  try {
    acquired = (await redis.set(key, token, { px: ttlMs, nx: true })) === "OK"
  } catch (err) {
    logger.warn({ err, scheduler: name }, "[scheduler] lock unavailable, skipping this run")
    return false
  }
  if (!acquired) return false

  try {
    await task()
  } finally {
    await redis.eval(RELEASE_SCHEDULER_LOCK_SCRIPT, [key], [token]).catch((err: unknown) => {
      logger.warn({ err, scheduler: name }, "[scheduler] failed to release lock")
    })
  }
  return true
}

const worker = createWorker<AppEvent & { [key: string]: unknown }>(APP_EVENTS_QUEUE, async (data, ctx) => {
  const event = data as AppEvent
  const skipTimelineRecord = data.skipTimelineRecord === true
  const failedSteps: string[] = []

  // Each consumer is tracked separately: on retry only the consumers that failed are
  // re-run, so a webhook failure no longer re-executes automations (duplicate SMS/emails).
  const runStep = async (step: string, fn: () => Promise<unknown>) => {
    if (ctx.isStepCompleted(step)) return
    try {
      await fn()
      await ctx.markStepCompleted(step)
    } catch (err) {
      failedSteps.push(step)
      logger.error(
        { err, step, event: event.name, workspaceId: event.workspaceId, attempt: ctx.attempt },
        "[worker] app event consumer failed"
      )
    }
  }

  if (!skipTimelineRecord && event.entityType && event.entityId) {
    const entityType = event.entityType
    const entityId = event.entityId
    await runStep("timeline", () =>
      recordTimelineEvent({
        workspaceId: event.workspaceId,
        entityType,
        entityId,
        type: event.name,
        payload: event.payload,
      })
    )
  }

  await runStep("automations", () => handleAutomationsForEvent(event))
  await runStep("workflows", () => handleWorkflowsForEvent(event))
  await runStep("webhooks", () => dispatchWebhooksForEvent(event))

  if (failedSteps.length > 0) {
    throw new Error(`app_event_consumers_failed:${failedSteps.join(",")}`)
  }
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

const telegramIncomingRetryWorker = createWorker<IncomingTelegramMessage & { [key: string]: unknown }>(
  TELEGRAM_INCOMING_RETRY_QUEUE,
  async (data) => {
    await handleIncomingTelegramMessage(data)
  }
)

const whatsAppIncomingRetryWorker = createWorker<WhatsAppWebMessageInput>(
  WHATSAPP_INCOMING_RETRY_QUEUE,
  async (data) => {
    await saveWhatsAppWebMessage(data)
  }
)

async function processWebhookDelivery(data: WebhookDeliveryPayload) {
  const delivery = data as WebhookDeliveryPayload
  logger.info({ url: delivery.url, attempt: delivery.attempt, maxAttempts: delivery.maxAttempts }, "[webhooks] delivering")

  const result = await deliverWebhook(delivery)

  if (result.success) {
    logger.info({ url: delivery.url }, "[webhooks] delivered successfully")
    return
  }

  logger.warn({ url: delivery.url, error: result.error }, "[webhooks] delivery failed")
  await scheduleRetry(delivery)
}

// Bitta kompaniyaning javob bermayotgan serveri qolganlarning webhook'larini to'xtatib qo'ymasligi uchun.
// shortcut: bir vaqtda shuncha server javob bermasa navbat baribir kutadi, unda har kompaniyaga alohida chegara kerak.
const WEBHOOK_WORKER_COUNT = 4

const webhookWorkers = Array.from({ length: WEBHOOK_WORKER_COUNT }, () =>
  createWorker<WebhookDeliveryPayload>(WEBHOOK_DELIVERY_QUEUE, processWebhookDelivery)
)

const timeBasedWorker = createWorker<TimeBasedAutomationJob>(TIME_BASED_AUTOMATION_QUEUE, async (data) => {
  await processTimeBasedAutomation(data)
})

const delayedAutomationWorker = createWorker<DelayedAutomationJob>(DELAYED_AUTOMATION_QUEUE, async (data) => {
  await processDelayedAutomationJob(data)
})

const workflowExecutionWorker = createWorker<WorkflowResumeJob>(WORKFLOW_EXECUTION_QUEUE, async (data) => {
  await processWorkflowResumeJob(data)
})

const smsBroadcastWorker = createWorker<SmsBroadcastJob>(SMS_BROADCAST_QUEUE, processSmsBroadcastJob)

const sipRecordingWorker = createWorker<SipRecordingJob>(SIP_RECORDING_QUEUE, processSipRecordingJob)

const storedFileCleanupWorker = createWorker<StoredFileCleanupJob>(STORED_FILE_CLEANUP_QUEUE, processStoredFileCleanupJob)

const utelWebhookRetryWorker = createWorker<UtelWebhookRetryJob>(UTEL_WEBHOOK_RETRY_QUEUE, processUtelWebhookRetryJob)

// Bitta sekin yoki javob bermayotgan kanal qolgan suhbatlarning xabarlarini to'xtatib qo'ymasligi uchun
// bir nechta worker ishlaydi; bitta suhbat ichidagi tartibni processOutboundMessage saqlaydi.
const OUTBOUND_WORKER_COUNT = 4

// Real-time chiquvchi xabarlar uchun tezroq poll (300ms) – useBlocking: false va pollInterval: 300
const outboundWorkers = Array.from({ length: OUTBOUND_WORKER_COUNT }, () =>
  createWorker<OutboundMessageJob & { [key: string]: unknown }>(
    OUTBOUND_MESSAGE_QUEUE,
    async (data, ctx) => {
      try {
        await processOutboundMessage(data as OutboundMessageJob, ctx)
      } catch (err) {
        if (!(err instanceof JobDeferredError)) {
          logger.error({ err }, "[outbound] job failed")
        }
        throw err
      }
    },
    { pollInterval: 300, useBlocking: false }
  )
)

worker.start()
inboundWorker.start()
telegramIncomingRetryWorker.start()
whatsAppIncomingRetryWorker.start()
webhookWorkers.forEach((webhookWorker) => webhookWorker.start())
timeBasedWorker.start()
delayedAutomationWorker.start()
workflowExecutionWorker.start()
smsBroadcastWorker.start()
sipRecordingWorker.start()
utelWebhookRetryWorker.start()
outboundWorkers.forEach((outboundWorker) => outboundWorker.start())
startOutboxEventWorker()
startTelegramHealthCheck()
startTelegramMediaWorker()
startTelegramMonitoringBot()
startTelegramBridge().catch((err: unknown) => {
  logger.error({ err }, "[telegram] bridge failed to start")
})

logger.info({ queue: APP_EVENTS_QUEUE }, "[worker] listening on queue")
logger.info({ queue: INBOUND_MESSAGE_QUEUE }, "[inbound] listening on queue")
logger.info({ queue: TELEGRAM_INCOMING_RETRY_QUEUE }, "[telegram-incoming-retry] listening on queue")
logger.info({ queue: WHATSAPP_INCOMING_RETRY_QUEUE }, "[whatsapp-incoming-retry] listening on queue")
logger.info({ queue: WEBHOOK_DELIVERY_QUEUE }, "[webhooks] listening on queue")
logger.info({ queue: OUTBOUND_MESSAGE_QUEUE }, "[outbound] listening on queue")
logger.info({ queue: TIME_BASED_AUTOMATION_QUEUE }, "[automation-time-based] listening on queue")
logger.info({ queue: DELAYED_AUTOMATION_QUEUE }, "[automation-delayed] listening on queue")
logger.info({ queue: WORKFLOW_EXECUTION_QUEUE }, "[workflow-executions] listening on queue")
logger.info({ queue: SMS_BROADCAST_QUEUE }, "[sms-broadcast] listening on queue")
logger.info({ queue: SIP_RECORDING_QUEUE }, "[sip-recording] listening on queue")
logger.info({ queue: STORED_FILE_CLEANUP_QUEUE }, "[stored-files] listening on queue")
logger.info({ queue: UTEL_WEBHOOK_RETRY_QUEUE }, "[utel-webhook-retry] listening on queue")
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
const SCHEDULER_LOCK_TTL_MS = 10 * 60 * 1000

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
    await runWithSchedulerLock("zernio-inbox-sync", SCHEDULER_LOCK_TTL_MS, async () => {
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
    })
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
    await runWithSchedulerLock("task-reminders", SCHEDULER_LOCK_TTL_MS, async () => {
      const count = await processTaskReminders()
      taskReminderBackoffMs = 0
      if (count > 0) {
        logger.info({ count }, "[tasks] Processed task reminders")
      }
      const deadlineCount = await processApproachingDeadlines()
      if (deadlineCount > 0) {
        logger.info({ count: deadlineCount }, "[deadlines] Emitted approaching deadlines")
      }
    })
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

// Trash purge runs once per ~day across all worker replicas. A Redis "last run" marker
// (instead of a bare 24h setInterval) makes it run shortly after startup and survive restarts.
const TRASH_PURGE_MARKER_KEY = "scheduler:trash-purge:last-run"
const TRASH_PURGE_MIN_INTERVAL_MS = 23 * 60 * 60 * 1000

async function runTrashPurgeIfDue() {
  if (trashPurgeRunning) return
  trashPurgeRunning = true
  try {
    let due = false
    try {
      due =
        (await redis.set(TRASH_PURGE_MARKER_KEY, String(Date.now()), {
          px: TRASH_PURGE_MIN_INTERVAL_MS,
          nx: true,
        })) === "OK"
    } catch (err) {
      logger.warn({ err }, "[cleanup] Trash purge marker unavailable, skipping this check")
      return
    }
    if (!due) return

    try {
      const count = await purgeOldTrash()
      if (count > 0) {
        logger.info({ count }, "[cleanup] Purged old trash items")
      }
    } catch (err) {
      // Allow the next hourly check to retry.
      await redis.del(TRASH_PURGE_MARKER_KEY).catch(() => 0)
      throw err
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
}

setTimeout(() => {
  void runTrashPurgeIfDue()
}, 2 * 60 * 1000).unref()
setInterval(() => {
  void runTrashPurgeIfDue()
}, 60 * 60 * 1000)

setInterval(async () => {
  if (leadDistributionDrainRunning) return
  leadDistributionDrainRunning = true
  try {
    await runWithSchedulerLock("lead-distribution-drain", SCHEDULER_LOCK_TTL_MS, async () => {
      const result = await drainAllCentralizedUnassignedLeads({
        workspaceLimit: 100,
        leadLimitPerWorkspace: 50,
        source: "worker_interval",
      })
      if (result.assigned > 0) {
        logger.info(result, "[lead-distribution] Worker backlog drain assigned leads")
      }
    })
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

// Brauzerini yopib, ishdan chiqishni bosmagan xodimlarning sessiyasi oxirgi ko'rilgan vaqtda yopiladi
let presenceCloseRunning = false
setInterval(async () => {
  if (presenceCloseRunning) return
  presenceCloseRunning = true
  try {
    await runWithSchedulerLock("presence-close-stale", SCHEDULER_LOCK_TTL_MS, async () => {
      await presenceService.closeStaleSessions()
    })
  } catch (err) {
    if (err instanceof Error && isDatabasePoolPressureError(err)) {
      await recoverPrismaAfterPoolPressure("presence-close-stale")
      return
    }
    logger.error({ err }, "[presence] Failed to close stale sessions")
  } finally {
    presenceCloseRunning = false
  }
}, 5 * 60 * 1000) // har 5 daqiqada

// ============================================
// Salary tasks: kechikish tekshiruvi + kunlik accrual
// ============================================
let salaryLateRunning = false
let salaryAccrualRunning = false

setInterval(async () => {
  if (salaryLateRunning) return
  salaryLateRunning = true
  try {
    await runWithSchedulerLock("salary-late-check", SCHEDULER_LOCK_TTL_MS, async () => {
      await processSalaryLatePenalties()
    })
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
    await runWithSchedulerLock("lead-sla-monitor", SCHEDULER_LOCK_TTL_MS, async () => {
      await processLeadSlaMonitor()
    })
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
  salaryAccrualRunning = true
  try {
    await runWithSchedulerLock("salary-daily-accrual", SCHEDULER_LOCK_TTL_MS, async () => {
      await processDailySalaryAccrual()
    })
  } catch (err) {
    if (err instanceof Error && isDatabasePoolPressureError(err)) {
      await recoverPrismaAfterPoolPressure("salary-daily-accrual")
      return
    }
    logger.error({ err }, "[salary] Daily accrual failed")
  } finally {
    salaryAccrualRunning = false
  }
}, 30 * 60 * 1000) // har 30 daqiqada: workspace vaqti bo'yicha tugagan, hali yopilmagan ish kunlari

// docker-compose'dagi stop_grace_period (60s) dan kichik: SIGKILL'gacha ulanishlar yopilib ulgurishi kerak.
const SHUTDOWN_JOB_WAIT_MS = 50_000

async function shutdown() {
  if (isShuttingDown) return
  isShuttingDown = true

  // Avval bajarilayotgan ishlar tugaydi: ular Telegram ko'prigi va bazadan foydalanadi.
  const jobsFinished = Promise.allSettled([
    worker.close(),
    inboundWorker.close(),
    telegramIncomingRetryWorker.close(),
    whatsAppIncomingRetryWorker.close(),
    ...webhookWorkers.map((webhookWorker) => webhookWorker.close()),
    timeBasedWorker.close(),
    delayedAutomationWorker.close(),
    workflowExecutionWorker.close(),
    smsBroadcastWorker.close(),
    sipRecordingWorker.close(),
    storedFileCleanupWorker.close(),
    utelWebhookRetryWorker.close(),
    ...outboundWorkers.map((outboundWorker) => outboundWorker.close()),
    stopTelegramMediaWorker(),
    stopOutboxEventWorker(),
    ...schedulerRuns,
  ]).then(() => true)
  const waitLimit = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), SHUTDOWN_JOB_WAIT_MS))
  if (!(await Promise.race([jobsFinished, waitLimit]))) {
    logger.warn({ waitMs: SHUTDOWN_JOB_WAIT_MS }, "[worker] running jobs did not finish before shutdown")
  }

  await stopTelegramBridge().catch(() => {})
  await stopTelegramHealthCheck().catch(() => {})
  stopTelegramMonitoringBot()
  await prisma.$disconnect().catch(() => {})
  process.exit(0)
}

process.on("SIGINT", shutdown)
process.on("SIGTERM", shutdown)
