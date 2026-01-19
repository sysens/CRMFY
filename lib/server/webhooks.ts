import crypto from "crypto"

import { prisma } from "./db"
import { logger } from "./logger"
import { createQueue } from "./queue"
import type { AppEvent } from "./events"

export const WEBHOOK_DELIVERY_QUEUE = "webhook-delivery"

export interface WebhookDeliveryPayload {
  subscriptionId: string
  url: string
  secret?: string
  event: {
    name: string
    workspaceId: string
    entityId?: string
    payload?: Record<string, unknown>
    timestamp: string
  }
  attempt: number
  maxAttempts: number
  [key: string]: unknown
}

const webhookQueue = createQueue(WEBHOOK_DELIVERY_QUEUE)

export function signPayload(payload: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(payload).digest("hex")
}

export async function dispatchWebhooksForEvent(event: AppEvent): Promise<void> {
  const subscriptions = await prisma.webhookSubscription.findMany({
    where: {
      workspaceId: event.workspaceId,
      enabled: true,
    },
  })

  for (const sub of subscriptions) {
    const events = sub.eventsJson as string[]
    const matchesAll = events.includes("*")
    const matchesEvent = events.includes(event.name)
    const matchesPrefix = events.some((e) => e.endsWith(".*") && event.name.startsWith(e.slice(0, -1)))

    if (!matchesAll && !matchesEvent && !matchesPrefix) {
      continue
    }

    const delivery: WebhookDeliveryPayload = {
      subscriptionId: sub.id,
      url: sub.url,
      secret: sub.secret,
      event: {
        name: event.name,
        workspaceId: event.workspaceId,
        entityId: event.entityId,
        payload: event.payload,
        timestamp: new Date().toISOString(),
      },
      attempt: 1,
      maxAttempts: 5,
    }

    await enqueueWebhookDelivery(delivery, `delivery:${sub.id}:${event.name}`)
  }
}

export async function enqueueWebhookDelivery(delivery: WebhookDeliveryPayload, jobId?: string): Promise<void> {
  await webhookQueue.add(jobId ?? `delivery:${delivery.subscriptionId}:${delivery.event.name}`, delivery, {
    maxAttempts: 1,
  })
}

export async function deliverWebhook(delivery: WebhookDeliveryPayload): Promise<{ success: boolean; status?: number; error?: string }> {
  const body = JSON.stringify(delivery.event)
  const signature = signPayload(body, delivery.secret ?? "")

  try {
    const response = await fetch(delivery.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Webhook-Signature": signature,
        "X-Webhook-Event": delivery.event.name,
        "X-Webhook-Timestamp": delivery.event.timestamp,
      },
      body,
      signal: AbortSignal.timeout(10_000),
    })

    if (response.ok) {
      return { success: true, status: response.status }
    }

    return { success: false, status: response.status, error: `HTTP ${response.status}` }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error"
    return { success: false, error: message }
  }
}

export async function scheduleRetry(delivery: WebhookDeliveryPayload): Promise<void> {
  if (delivery.attempt >= delivery.maxAttempts) {
  logger.error({
    subscriptionId: delivery.subscriptionId,
    statusCode: delivery.responseCode,
    error: delivery.responseBody,
  }, "[webhooks] max attempts reached")
    return
  }

  const nextAttempt = delivery.attempt + 1
  const backoffMs = Math.min(1000 * Math.pow(2, delivery.attempt), 60_000)

  const retryDelivery: WebhookDeliveryPayload = {
    ...delivery,
    attempt: nextAttempt,
  }

  await webhookQueue.add(`retry:${delivery.subscriptionId}:${delivery.event.name}:${nextAttempt}`, retryDelivery, {
    delay: backoffMs,
    maxAttempts: 1,
  })

  logger.info({ nextAttempt, maxAttempts: delivery.maxAttempts, backoffMs }, "[webhooks] scheduled retry")
}