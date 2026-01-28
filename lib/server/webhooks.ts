import crypto from "crypto"
import net from "net"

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
  const idempotencyKey = `${delivery.subscriptionId}:${delivery.event.name}:${delivery.event.timestamp}:${delivery.event.entityId ?? ""}`

  try {
    const parsedUrl = new URL(delivery.url)
    const allowInsecure = process.env.WEBHOOK_ALLOW_INSECURE === "true"

    if (!allowInsecure && parsedUrl.protocol !== "https:") {
      return { success: false, error: "Insecure webhook URL" }
    }

    if (isPrivateHost(parsedUrl.hostname)) {
      logger.warn({ url: delivery.url }, "[webhooks] blocked private host")
      return { success: false, error: "Blocked webhook host" }
    }

    const response = await fetch(delivery.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Webhook-Signature": signature,
        "X-Webhook-Event": delivery.event.name,
        "X-Webhook-Timestamp": delivery.event.timestamp,
        "X-Webhook-Id": idempotencyKey,
        "X-Webhook-Delivery": `${delivery.subscriptionId}:${delivery.attempt}`,
      },
      body,
      signal: AbortSignal.timeout(10_000),
    })

    if (response.ok) {
      logger.info({ subscriptionId: delivery.subscriptionId, status: response.status }, "[webhooks] delivery ok")
      return { success: true, status: response.status }
    }

    logger.warn({ subscriptionId: delivery.subscriptionId, status: response.status }, "[webhooks] delivery failed")
    return { success: false, status: response.status, error: `HTTP ${response.status}` }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error"
    logger.warn({ err }, "[webhooks] delivery error")
    return { success: false, error: message }
  }
}

function isPrivateHost(hostname: string): boolean {
  const lower = hostname.toLowerCase()
  if (lower === "localhost" || lower.endsWith(".local")) return true

  if (net.isIP(hostname)) {
    return isPrivateIp(hostname)
  }

  return false
}

function isPrivateIp(ip: string): boolean {
  if (ip === "::1") return true
  if (ip.startsWith("fc") || ip.startsWith("fd")) return true
  if (ip.startsWith("fe80:")) return true

  const parts = ip.split(".").map((p) => Number(p))
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p))) return false

  const [a, b] = parts
  if (a === 10) return true
  if (a === 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true

  return false
}

export async function scheduleRetry(delivery: WebhookDeliveryPayload): Promise<void> {
  if (delivery.attempt >= delivery.maxAttempts) {
  logger.error({
    subscriptionId: delivery.subscriptionId,
    attempt: delivery.attempt,
    maxAttempts: delivery.maxAttempts,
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