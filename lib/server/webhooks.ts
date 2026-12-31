import crypto from "crypto"
import dns, { type LookupAddress } from "dns"
import http, { type IncomingMessage } from "http"
import https, { type RequestOptions as HttpsRequestOptions } from "https"
import net, { type LookupFunction } from "net"

import { invalidateCache, setCache } from "./cache"
import { prisma } from "./db"
import { logger } from "./logger"
import { createQueue } from "./queue"
import { getQueuedAppEventNames, isQueuedAppEventName, type AppEvent } from "./events"
import { isBlockedHostname, isBlockedIpAddress, normalizeHost, validateWebhookTargetUrl } from "./webhook-url"

export { isBlockedIpAddress, validateWebhookTargetUrl }

export const WEBHOOK_DELIVERY_QUEUE = "webhook-delivery"

/** Bitta workspace uchun webhook obunalari chegarasi. */
export const MAX_WEBHOOK_SUBSCRIPTIONS_PER_WORKSPACE = 50

const WEBHOOK_TIMEOUT_MS = 10_000
/** Qabul qiluvchi server qayta ishga tushishi yoki yangilanishi uchun yetarli kutish: 1 daqiqa, 5 daqiqa, 30 daqiqa, 2 soat. */
const WEBHOOK_RETRY_DELAYS_MS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 60 * 60_000]
const WEBHOOK_LAST_FAILURE_TTL_SECONDS = 30 * 24 * 60 * 60

/** Oxirgi yetkazilmagan xabar. `willRetry` — hali qayta uriniladi. */
export interface WebhookLastFailure {
  at: string
  error: string
  willRetry?: boolean
}

// shortcut: faqat oxirgi xato Redis'da turadi, yetkazishlar tarixi kerak bo'lsa jadval qo'shiladi.
export function webhookLastFailureKey(subscriptionId: string): string {
  return `webhook:last-failure:${subscriptionId}`
}

/** Alohida kalit: vaqtinchalik xato va undan keyingi muvaffaqiyat butunlay yo'qolgan xabar yozuvini o'chirmasin. */
export function webhookRetryingFailureKey(subscriptionId: string): string {
  return `webhook:retrying-failure:${subscriptionId}`
}
const WEBHOOK_USER_AGENT = "CRMFY-Webhooks/1.0"

export interface WebhookDeliveryPayload {
  subscriptionId: string
  url: string
  /**
   * DEPRECATED: secret endi navbatdagi job'ga ko'chirilmaydi — yetkazish vaqtida
   * DB'dan o'qiladi. Faqat orqaga moslik uchun (eski job'lar / legacy navbat) qoldirilgan.
   */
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

export interface WebhookDeliveryResult {
  success: boolean
  status?: number
  error?: string
  /** false — qayta urinish befoyda (masalan, redirect, bloklangan host, obuna o'chirilgan). */
  retryable?: boolean
}

const webhookQueue = createQueue<WebhookDeliveryPayload>(WEBHOOK_DELIVERY_QUEUE, {
  // Worker yetkazish paytida o'chib qolsa, xabar oddiy xatodagi kabi qayta rejalashtiriladi.
  onAbandoned: scheduleRetry,
})
const RESERVED_WEBHOOK_HEADERS = new Set([
  "content-type",
  "content-length",
  "transfer-encoding",
  "connection",
  "host",
  "x-webhook-signature",
  "x-webhook-event",
  "x-webhook-timestamp",
  "x-webhook-id",
  "x-webhook-delivery",
  "x-crmfy-timestamp",
  "x-crmfy-signature",
])
const HTTP_HEADER_NAME_PATTERN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/

/**
 * deliverWebhook qayta urinib bo'lmaydigan xato qaytargan delivery obyektlari.
 * scheduleRetry shu yerdan tekshiradi (worker ikkalasiga bitta obyektni uzatadi).
 */
const nonRetryableDeliveries = new WeakSet<object>()

// ============================================
// Signature
// ============================================

export function signPayload(payload: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(payload).digest("hex")
}

/**
 * Imzo sarlavhalari:
 *   X-CRMFY-Timestamp: <unix seconds>
 *   X-CRMFY-Signature: sha256=<hex(HMAC-SHA256(secret, `${timestamp}.${body}`))>
 * Qabul qiluvchi timestamp'ni (masalan, ±5 daqiqa) tekshirib replay'ni rad etishi kerak.
 * Legacy `X-Webhook-Signature` (faqat body ustidan HMAC) eski integratsiyalar uchun saqlanadi.
 */
export function buildWebhookSignatureHeaders(
  body: string,
  secret: string | null | undefined,
  timestampSeconds: number = Math.floor(Date.now() / 1000)
): Record<string, string> {
  const timestamp = String(timestampSeconds)
  const headers: Record<string, string> = { "X-CRMFY-Timestamp": timestamp }
  if (secret) {
    headers["X-CRMFY-Signature"] = `sha256=${signPayload(`${timestamp}.${body}`, secret)}`
    headers["X-Webhook-Signature"] = signPayload(body, secret)
  }
  return headers
}

// ============================================
// Supported events (only events that are actually queued reach webhooks)
// ============================================

/** Webhook obunalari uchun tanlash mumkin bo'lgan event'lar: "*", "prefix.*" va aniq nomlar. */
export function getWebhookSubscriptionAvailableEvents(): string[] {
  const names = Array.from(new Set(getQueuedAppEventNames())).sort()
  const prefixes = Array.from(
    new Set(
      names
        .map((name) => name.split(".")[0])
        .filter((prefix): prefix is string => Boolean(prefix))
    )
  )
    .sort()
    .map((prefix) => `${prefix}.*`)
  return ["*", ...prefixes, ...names]
}

/** Obuna event pattern'i haqiqatan yetkaziladigan kamida bitta event'ga mos keladimi. */
export function isSupportedWebhookEventPattern(pattern: string): boolean {
  if (pattern === "*") return true
  if (pattern.endsWith(".*")) {
    const prefix = pattern.slice(0, -1)
    if (prefix.length < 2) return false
    return getQueuedAppEventNames().some((name) => name.startsWith(prefix))
  }
  return isQueuedAppEventName(pattern)
}

function subscriptionMatchesEvent(eventsJson: unknown, eventName: string): boolean {
  if (!Array.isArray(eventsJson)) return false
  const events = eventsJson.filter((value): value is string => typeof value === "string")
  if (events.includes("*") || events.includes(eventName)) return true
  return events.some((pattern) => pattern.endsWith(".*") && eventName.startsWith(pattern.slice(0, -1)))
}

// ============================================
// SSRF protection
// ============================================

export class WebhookBlockedAddressError extends Error {
  readonly code = "ERR_WEBHOOK_BLOCKED_ADDRESS"

  constructor(message: string) {
    super(message)
    this.name = "WebhookBlockedAddressError"
  }
}

function isWebhookBlockedAddressError(error: unknown): boolean {
  return (
    error instanceof WebhookBlockedAddressError ||
    (typeof error === "object" &&
      error !== null &&
      (error as { code?: unknown }).code === "ERR_WEBHOOK_BLOCKED_ADDRESS")
  )
}

export type WebhookDnsResolver = (hostname: string) => Promise<LookupAddress[]>

const defaultDnsResolver: WebhookDnsResolver = (hostname) =>
  dns.promises.lookup(hostname, { all: true, verbatim: true })

/**
 * `http(s).request({ lookup })` uchun lookup: DNS'ni o'zi hal qiladi, birorta manzil
 * ichki tarmoqqa tegishli bo'lsa ulanishni rad etadi va faqat tekshirilgan manzillarni
 * qaytaradi. Socket aynan shu manzillarga ulanadi — tekshiruv va ulanish o'rtasida
 * DNS rebinding oynasi qolmaydi. Hostname o'zgarmaydi, shuning uchun TLS SNI va
 * sertifikat tekshiruvi hostname bo'yicha ishlaydi.
 *
 * Eslatma: undici `Agent({ connect: { lookup } })` Bun runtime'ida stub (lookup
 * chaqirilmaydi) — worker Bun'da ishlaydi, shuning uchun node:http(s) ishlatiladi.
 */
export function createSafeWebhookLookup(resolver: WebhookDnsResolver = defaultDnsResolver): LookupFunction {
  return (hostname, options, callback) => {
    const lookupOptions: { all?: boolean; family?: unknown } =
      typeof options === "object" && options !== null ? options : {}
    const wantsAll = lookupOptions.all === true
    const rawFamily = lookupOptions.family
    const requestedFamily =
      rawFamily === 4 || rawFamily === "IPv4" ? 4 : rawFamily === 6 || rawFamily === "IPv6" ? 6 : 0

    const finish = (addresses: LookupAddress[]) => {
      if (addresses.length === 0) {
        const error = Object.assign(new Error(`No address found for ${hostname}`), { code: "ENOTFOUND" })
        callback(error, wantsAll ? [] : "", undefined)
        return
      }
      const blocked = addresses.find((entry) => isBlockedIpAddress(entry.address))
      if (blocked) {
        callback(new WebhookBlockedAddressError(`Blocked webhook address for ${hostname}`), wantsAll ? [] : "", undefined)
        return
      }
      const usable =
        requestedFamily === 4 || requestedFamily === 6
          ? addresses.filter((entry) => entry.family === requestedFamily)
          : addresses
      if (usable.length === 0) {
        const error = Object.assign(new Error(`No IPv${requestedFamily} address for ${hostname}`), { code: "ENOTFOUND" })
        callback(error, wantsAll ? [] : "", undefined)
        return
      }
      if (wantsAll) {
        callback(null, usable)
      } else {
        callback(null, usable[0].address, usable[0].family)
      }
    }

    const host = normalizeHost(hostname)
    if (net.isIP(host)) {
      finish([{ address: host, family: net.isIP(host) }])
      return
    }

    resolver(host).then(finish, (error: unknown) => {
      const err = error instanceof Error ? error : new Error(String(error))
      callback(err as NodeJS.ErrnoException, wantsAll ? [] : "", undefined)
    })
  }
}

const safeWebhookLookup = createSafeWebhookLookup()

// ============================================
// Transport
// ============================================

export interface WebhookHttpRequest {
  url: URL
  body: string
  headers: Record<string, string>
  timeoutMs: number
  lookup: LookupFunction
}

export interface WebhookHttpResponse {
  status: number
  location?: string
}

export type WebhookTransport = (request: WebhookHttpRequest) => Promise<WebhookHttpResponse>

/**
 * Bitta POST so'rov. Redirect'lar HECH QACHON kuzatilmaydi (node:http buni o'zi
 * qilmaydi) — 3xx javob chaqiruvchiga qaytariladi va xato deb hisoblanadi.
 */
export function postWebhookRequest(request: WebhookHttpRequest): Promise<WebhookHttpResponse> {
  return new Promise<WebhookHttpResponse>((resolve, reject) => {
    const isHttps = request.url.protocol === "https:"
    let settled = false

    const options: HttpsRequestOptions = {
      protocol: request.url.protocol,
      hostname: normalizeHost(request.url.hostname),
      port: request.url.port ? Number(request.url.port) : undefined,
      path: `${request.url.pathname || "/"}${request.url.search}`,
      method: "POST",
      headers: {
        ...request.headers,
        "Content-Length": String(Buffer.byteLength(request.body)),
      },
      agent: false,
      lookup: request.lookup,
    }

    const onResponse = (res: IncomingMessage) => {
      if (settled) {
        res.destroy()
        return
      }
      settled = true
      clearTimeout(timer)
      const location = typeof res.headers.location === "string" ? res.headers.location : undefined
      const status = res.statusCode ?? 0
      res.on("error", () => undefined)
      // Javob tanasi kerak emas — sekin/cheksiz tanani kutmaymiz.
      res.destroy()
      resolve({ status, location })
    }

    const req = isHttps ? https.request(options, onResponse) : http.request(options, onResponse)

    const timer = setTimeout(() => {
      req.destroy(new Error(`Server ${request.timeoutMs / 1000} soniyada javob bermadi`))
    }, request.timeoutMs)

    req.on("error", (error: Error) => {
      clearTimeout(timer)
      if (settled) return
      settled = true
      reject(error)
    })

    req.end(request.body)
  })
}

let webhookTransport: WebhookTransport = postWebhookRequest

/** Faqat testlar uchun: transportni almashtirish (null — default). */
export function __setWebhookTransportForTests(transport: WebhookTransport | null): void {
  webhookTransport = transport ?? postWebhookRequest
}

// ============================================
// Secret resolution (secret is never stored in the queue)
// ============================================

type SecretResolution = { ok: true; secret: string | null } | { ok: false; error: string }

function readConfigSecret(config: unknown): string | null {
  if (!config || typeof config !== "object" || Array.isArray(config)) return null
  const secret = (config as Record<string, unknown>).secret
  return typeof secret === "string" && secret.length > 0 ? secret : null
}

function readConfigUrl(config: unknown): string | null {
  if (!config || typeof config !== "object" || Array.isArray(config)) return null
  const url = (config as Record<string, unknown>).url
  return typeof url === "string" ? url : null
}

function splitOnce(value: string): [string, string | null] {
  const index = value.indexOf(":")
  return index < 0 ? [value, null] : [value.slice(0, index), value.slice(index + 1)]
}

/**
 * Imzo kalitini yetkazish vaqtida o'qiydi:
 *  - "automation:<ruleId>:<actionId>" → AutomationAction.configJson.secret
 *    (eski "automation:<ruleId>" formati — shu qoidaning URL'i mos send_webhook amali)
 *  - "workflow:<workflowId>:<nodeId>" → WorkflowNode.config.secret
 *  - aks holda → WebhookSubscription.secret (id + workspaceId, obuna yoqilgan bo'lishi shart)
 * Orqaga moslik: job'da `secret` bo'lsa (eski job'lar), o'sha ishlatiladi.
 */
export async function resolveWebhookDeliverySecret(delivery: WebhookDeliveryPayload): Promise<SecretResolution> {
  if (typeof delivery.secret === "string") {
    return { ok: true, secret: delivery.secret || null }
  }

  const workspaceId = delivery.event.workspaceId
  const subscriptionId = delivery.subscriptionId

  if (subscriptionId === "legacy-webhook-queue") {
    return { ok: true, secret: null }
  }

  if (subscriptionId.startsWith("automation:")) {
    const [ruleId, actionId] = splitOnce(subscriptionId.slice("automation:".length))
    if (!ruleId) return { ok: false, error: "Invalid automation webhook reference" }

    if (actionId) {
      const action = await prisma.automationAction.findFirst({
        where: { id: actionId, ruleId, workspaceId },
        select: { configJson: true },
      })
      if (!action) return { ok: false, error: "Automation webhook action not found" }
      return { ok: true, secret: readConfigSecret(action.configJson) }
    }

    const actions = await prisma.automationAction.findMany({
      where: { ruleId, workspaceId, type: "send_webhook" },
      select: { configJson: true },
    })
    const match = actions.find(
      (action: { configJson: unknown }) => readConfigUrl(action.configJson) === delivery.url
    )
    if (!match) return { ok: false, error: "Automation webhook action not found" }
    return { ok: true, secret: readConfigSecret(match.configJson) }
  }

  if (subscriptionId.startsWith("workflow:")) {
    const [workflowId, nodeId] = splitOnce(subscriptionId.slice("workflow:".length))
    if (!workflowId || !nodeId) return { ok: false, error: "Invalid workflow webhook reference" }
    const node = await prisma.workflowNode.findFirst({
      where: { id: nodeId, workflowId, workflow: { workspaceId } },
      select: { config: true },
    })
    if (!node) return { ok: false, error: "Workflow webhook node not found" }
    return { ok: true, secret: readConfigSecret(node.config) }
  }

  const subscription = await prisma.webhookSubscription.findFirst({
    where: { id: subscriptionId, workspaceId },
    select: { secret: true, enabled: true },
  })
  if (!subscription) return { ok: false, error: "Webhook subscription not found" }
  if (!subscription.enabled) return { ok: false, error: "Webhook subscription disabled" }
  return { ok: true, secret: subscription.secret || null }
}

// ============================================
// Dispatch & delivery
// ============================================

export async function dispatchWebhooksForEvent(event: AppEvent): Promise<void> {
  const subscriptions = await prisma.webhookSubscription.findMany({
    where: {
      workspaceId: event.workspaceId,
      enabled: true,
    },
    // secret ataylab tanlanmaydi — u navbatga (Redis) yozilmaydi.
    select: { id: true, url: true, eventsJson: true },
  })

  for (const sub of subscriptions) {
    if (!subscriptionMatchesEvent(sub.eventsJson, event.name)) {
      continue
    }

    const delivery: WebhookDeliveryPayload = {
      subscriptionId: sub.id,
      url: sub.url,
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

export async function deliverWebhook(delivery: WebhookDeliveryPayload): Promise<WebhookDeliveryResult> {
  const body = JSON.stringify(delivery.event)
  const idempotencyKey = `${delivery.subscriptionId}:${delivery.event.name}:${delivery.event.timestamp}:${delivery.event.entityId ?? ""}`

  const fail = async (
    error: string,
    extra: { status?: number; retryable?: boolean } = {}
  ): Promise<WebhookDeliveryResult> => {
    const retryable = extra.retryable ?? true
    if (!retryable) nonRetryableDeliveries.add(delivery)
    const willRetry = retryable && delivery.attempt < delivery.maxAttempts
    const failure: WebhookLastFailure = { at: new Date().toISOString(), error }
    const retryingKey = webhookRetryingFailureKey(delivery.subscriptionId)
    if (willRetry) {
      await setCache(retryingKey, { ...failure, willRetry }, WEBHOOK_LAST_FAILURE_TTL_SECONDS)
    } else {
      await setCache(webhookLastFailureKey(delivery.subscriptionId), failure, WEBHOOK_LAST_FAILURE_TTL_SECONDS)
      await invalidateCache(retryingKey)
    }
    return {
      success: false,
      error,
      retryable,
      ...(extra.status !== undefined ? { status: extra.status } : {}),
    }
  }

  try {
    const validation = validateWebhookTargetUrl(delivery.url)
    if (!validation.ok) {
      logger.warn({ subscriptionId: delivery.subscriptionId, error: validation.error }, "[webhooks] rejected webhook URL")
      return fail(validation.error, { retryable: false })
    }

    const secretResolution = await resolveWebhookDeliverySecret(delivery)
    if (!secretResolution.ok) {
      logger.warn({ subscriptionId: delivery.subscriptionId, error: secretResolution.error }, "[webhooks] delivery skipped")
      // Obuna o'chirilgan yoki yo'q: bu yetkazish xatosi emas, haqiqiy oxirgi xatoni almashtirmaydi.
      nonRetryableDeliveries.add(delivery)
      return { success: false, error: secretResolution.error, retryable: false }
    }

    const response = await webhookTransport({
      url: validation.url,
      body,
      timeoutMs: WEBHOOK_TIMEOUT_MS,
      lookup: safeWebhookLookup,
      headers: {
        "User-Agent": WEBHOOK_USER_AGENT,
        ...toSafeWebhookHeaders(delivery.headers),
        "Content-Type": "application/json",
        ...buildWebhookSignatureHeaders(body, secretResolution.secret),
        "X-Webhook-Event": delivery.event.name,
        "X-Webhook-Timestamp": delivery.event.timestamp,
        "X-Webhook-Id": idempotencyKey,
        "X-Webhook-Delivery": `${delivery.subscriptionId}:${delivery.attempt}`,
      },
    })

    if (response.status >= 300 && response.status < 400) {
      logger.warn(
        { subscriptionId: delivery.subscriptionId, status: response.status },
        "[webhooks] redirect response not followed"
      )
      return fail(`Server boshqa manzilga yo'naltirdi (HTTP ${response.status})`, { status: response.status, retryable: false })
    }

    if (response.status >= 200 && response.status < 300) {
      logger.info({ subscriptionId: delivery.subscriptionId, status: response.status }, "[webhooks] delivery ok")
      await invalidateCache(webhookRetryingFailureKey(delivery.subscriptionId))
      return { success: true, status: response.status }
    }

    logger.warn({ subscriptionId: delivery.subscriptionId, status: response.status }, "[webhooks] delivery failed")
    return fail(`HTTP ${response.status}`, { status: response.status })
  } catch (err) {
    if (isWebhookBlockedAddressError(err)) {
      logger.warn({ subscriptionId: delivery.subscriptionId }, "[webhooks] blocked private host")
      return fail("Ichki yoki mahalliy tarmoq manziliga webhook yuborib bo'lmaydi", { retryable: false })
    }
    // Tarmoq xatosining matni inglizcha yoki bo'sh bo'ladi (bir necha IP'li host) — sababini kodi bildiradi.
    const code = (err as NodeJS.ErrnoException | null)?.code
    const message = code
      ? `Serverga ulanib bo'lmadi (${code})`
      : (err instanceof Error && err.message) || "Noma'lum xato"
    logger.warn({ err, subscriptionId: delivery.subscriptionId }, "[webhooks] delivery error")
    return fail(message)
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

    if (typeof value !== "string" || /[\r\n\0]/.test(value)) {
      logger.warn({ headerName: name }, "[webhooks] skipped invalid custom header value")
      continue
    }

    safeHeaders[name] = value
  }

  return safeHeaders
}

export async function scheduleRetry(delivery: WebhookDeliveryPayload): Promise<void> {
  if (nonRetryableDeliveries.has(delivery)) {
    logger.warn(
      { subscriptionId: delivery.subscriptionId, attempt: delivery.attempt },
      "[webhooks] delivery failed permanently, not retrying"
    )
    return
  }

  if (delivery.attempt >= delivery.maxAttempts) {
    logger.error({
      subscriptionId: delivery.subscriptionId,
      attempt: delivery.attempt,
      maxAttempts: delivery.maxAttempts,
    }, "[webhooks] max attempts reached")
    return
  }

  const nextAttempt = delivery.attempt + 1
  const backoffMs = WEBHOOK_RETRY_DELAYS_MS[Math.min(delivery.attempt, WEBHOOK_RETRY_DELAYS_MS.length) - 1]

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
