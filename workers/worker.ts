import "dotenv/config"

import { createWorker } from "../lib/server/queue"
import { APP_EVENTS_QUEUE, type AppEvent, recordTimelineEvent } from "../lib/server/events"
import { TIME_BASED_AUTOMATION_QUEUE, handleAutomationsForEvent, processTimeBasedAutomation, type TimeBasedAutomationJob } from "../lib/server/automations"
import {
  WEBHOOK_DELIVERY_QUEUE,
  type WebhookDeliveryPayload,
  dispatchWebhooksForEvent,
  deliverWebhook,
  scheduleRetry,
} from "../lib/server/webhooks"
import { OUTBOUND_MESSAGE_QUEUE, processOutboundMessage, type OutboundMessageJob } from "../lib/server/outbound"
import { INBOUND_MESSAGE_QUEUE, processInboundMessage, type InboundMessageJob } from "../lib/server/inbound"
import { captureError } from "../lib/server/monitoring"
// import { initializeAllClients, startHealthCheck, stopHealthCheck } from "../lib/server/telegram-client"
import { processTaskReminders } from "../lib/server/tasks"
import { purgeOldTrash } from "../lib/server/trash"

interface JobWrapper<T> {
  id?: string
  data: T
}

const worker = createWorker<AppEvent & { [key: string]: unknown }>(APP_EVENTS_QUEUE, async (data) => {
  const event = data as AppEvent

  if (event.entityType && event.entityId) {
    await recordTimelineEvent({
      workspaceId: event.workspaceId,
      entityType: event.entityType,
      entityId: event.entityId,
      type: event.name,
      payload: event.payload,
    })
  }

  await handleAutomationsForEvent(event)
  await dispatchWebhooksForEvent(event)
})

const inboundWorker = createWorker<InboundMessageJob & { [key: string]: unknown }>(INBOUND_MESSAGE_QUEUE, async (data) => {
  try {
    console.log(`[inbound] processing job for workspace ${data.workspaceId}`)
    await processInboundMessage(data as InboundMessageJob)
  } catch (err) {
    console.error(`[inbound] job failed`, { err })
    throw err
  }
})

const webhookWorker = createWorker<WebhookDeliveryPayload & { [key: string]: unknown }>(WEBHOOK_DELIVERY_QUEUE, async (data) => {
  const delivery = data as WebhookDeliveryPayload
  console.log(`[webhooks] delivering to ${delivery.url} (attempt ${delivery.attempt}/${delivery.maxAttempts})`)

  const result = await deliverWebhook(delivery)

  if (result.success) {
    console.log(`[webhooks] delivered successfully to ${delivery.url}`)
    return
  }

  console.warn(`[webhooks] delivery failed: ${result.error}`)
  await scheduleRetry(delivery)
})

const timeBasedWorker = createWorker<TimeBasedAutomationJob>(TIME_BASED_AUTOMATION_QUEUE, async (data) => {
  await processTimeBasedAutomation(data)
})

const outboundWorker = createWorker<OutboundMessageJob & { [key: string]: unknown }>(OUTBOUND_MESSAGE_QUEUE, async (data) => {
  try {
    await processOutboundMessage(data as OutboundMessageJob)
  } catch (err) {
    console.error(`[outbound] job failed`, { err })
    throw err
  }
})

worker.start()
inboundWorker.start()
webhookWorker.start()
timeBasedWorker.start()
outboundWorker.start()

console.log(`[worker] listening on queue: ${APP_EVENTS_QUEUE}`)
console.log(`[inbound] listening on queue: ${INBOUND_MESSAGE_QUEUE}`)
console.log(`[webhooks] listening on queue: ${WEBHOOK_DELIVERY_QUEUE}`)
console.log(`[outbound] listening on queue: ${OUTBOUND_MESSAGE_QUEUE}`)
console.log(`[automation-time-based] listening on queue: ${TIME_BASED_AUTOMATION_QUEUE}`)

// Telegram clients are now handled by the bridge/microservice
// initializeAllClients()
//   .then(() => {
//     console.log("[telegram] Telegram clients initialized")
//     startHealthCheck(60000)
//     console.log("[telegram] Health check started (60s interval)")
//   })
//   .catch((err: Error) => console.error("[telegram] Failed to initialize clients:", err))

setInterval(async () => {
  try {
    const count = await processTaskReminders()
    if (count > 0) {
      console.log(`[tasks] Processed ${count} task reminders`)
    }
  } catch (err) {
    console.error(`[tasks] Failed to process task reminders`, err)
  }
}, 60 * 1000)

setInterval(async () => {
  try {
    const count = await purgeOldTrash()
    if (count > 0) {
      console.log(`[cleanup] Purged ${count} old trash items`)
    }
  } catch (err) {
    console.error(`[cleanup] Failed to purge old trash`, err)
  }
}, 24 * 60 * 60 * 1000)

async function shutdown() {
  // stopHealthCheck()
  await Promise.allSettled([
    worker.close(),
    inboundWorker.close(),
    webhookWorker.close(),
    timeBasedWorker.close(),
    outboundWorker.close(),
  ])
  process.exit(0)
}

process.on("SIGINT", shutdown)
process.on("SIGTERM", shutdown)
