import crypto from "crypto"
import { lookup } from "dns/promises"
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
  headers?: Record<string, string>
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
const RESERVED_WEBHOOK_HEADERS = new Set([
  "content-type",
  "x-webhook-signature",
  "x-webhook-event",
  "x-webhook-timestamp",
  "x-webhook-id",
  "x-webhook-delivery",
])
const HTTP_HEADER_NAME_PATTERN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/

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

    if (parsedUrl.username || parsedUrl.password) {
      return { success: false, error: "Webhook URL must not include credentials" }
    }

    if (await isBlockedWebhookHost(parsedUrl.hostname)) {
      logger.warn({ url: delivery.url }, "[webhooks] blocked private host")
      return { success: false, error: "Blocked webhook host" }
    }

    const extraHeaders = toSafeWebhookHeaders(delivery.headers)
    const response = await fetch(delivery.url, {
      method: "POST",
      headers: {
        ...extraHeaders,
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

function toSafeWebhookHeaders(headers?: Record<string, string>): Record<string, string> {
  if (!headers) return {}

  const safeHeaders: Record<string, string> = {}
  for (const [name, value] of Object.entries(headers)) {
    const normalizedName = name.trim().toLowerCase()
    if (!normalizedName || RESERVED_WEBHOOK_HEADERS.has(normalizedName)) {
      continue
    }

    if (!HTTP_HEADER_NAME_PATTERN.test(name)) {
      logger.warn({ headerName: name }, "[webhooks] skipped invalid custom header name")
      continue
    }

    safeHeaders[name] = value
  }

  return safeHeaders
}

async function isBlockedWebhookHost(hostname: string): Promise<boolean> {
  const lower = hostname.toLowerCase()
  if (lower === "localhost" || lower.endsWith(".local")) return true

  if (net.isIP(hostname)) {
    return isPrivateIp(hostname)
  }

  try {
    const addresses = await lookup(hostname, { all: true, verbatim: true })
    if (addresses.length === 0) {
      return true
    }

    return addresses.some((address) => isPrivateIp(address.address))
  } catch (error) {
    logger.warn({ err: error, hostname }, "[webhooks] dns lookup failed")
    return true
  }
}

function isPrivateIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase()
  if (!normalized) return true

  if (normalized === "::" || normalized === "::1") return true
  if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true
  if (normalized.startsWith("fe80:")) return true
  if (normalized.startsWith("fec0:")) return true
  if (normalized.startsWith("::ffff:")) {
    const embeddedIpv4 = normalized.slice("::ffff:".length)
    if (net.isIP(embeddedIpv4) === 4) {
      return isPrivateIp(embeddedIpv4)
    }
  }
  if (net.isIP(normalized) === 6) {
    return false
  }

  const parts = normalized.split(".").map((p) => Number(p))
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p))) return false

  const [a, b] = parts
  if (a === 0) return true
  if (a === 10) return true
  if (a === 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  if (a === 192 && b === 0) return true
  if (a === 198 && (b === 18 || b === 19)) return true
  if (a >= 224) return true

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
