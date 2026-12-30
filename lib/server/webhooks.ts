import crypto from "crypto"
import dns, { type LookupAddress } from "dns"
import http, { type IncomingMessage } from "http"
import https, { type RequestOptions as HttpsRequestOptions } from "https"
import net, { type LookupFunction } from "net"

import { setCache } from "./cache"
import { prisma } from "./db"
import { logger } from "./logger"
import { createQueue } from "./queue"
import { getQueuedAppEventNames, isQueuedAppEventName, type AppEvent } from "./events"

export const WEBHOOK_DELIVERY_QUEUE = "webhook-delivery"

/** Bitta workspace uchun webhook obunalari chegarasi. */
export const MAX_WEBHOOK_SUBSCRIPTIONS_PER_WORKSPACE = 50

const WEBHOOK_TIMEOUT_MS = 10_000
/** Qabul qiluvchi server qayta ishga tushishi yoki yangilanishi uchun yetarli kutish: 1 daqiqa, 5 daqiqa, 30 daqiqa, 2 soat. */
const WEBHOOK_RETRY_DELAYS_MS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 60 * 60_000]
const WEBHOOK_LAST_FAILURE_TTL_SECONDS = 30 * 24 * 60 * 60

/** Barcha urinishlardan keyin ham yetkazilmagan oxirgi xabar. */
export interface WebhookLastFailure {
  at: string
  error: string
}

// shortcut: faqat oxirgi xato Redis'da turadi, yetkazishlar tarixi kerak bo'lsa jadval qo'shiladi.
export function webhookLastFailureKey(subscriptionId: string): string {
  return `webhook:last-failure:${subscriptionId}`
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

const webhookQueue = createQueue(WEBHOOK_DELIVERY_QUEUE)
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

function normalizeHost(hostname: string): string {
  let host = hostname.trim().toLowerCase()
  if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1)
  if (host.endsWith(".")) host = host.slice(0, -1)
  return host
}

function isBlockedHostname(hostname: string): boolean {
  const host = normalizeHost(hostname)
  if (!host) return true
  if (host === "localhost" || host.endsWith(".localhost")) return true
  if (host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".home.arpa")) return true
  return false
}

function parseIpv4(ip: string): number[] | null {
  if (net.isIP(ip) !== 4) return null
  const parts = ip.split(".").map((part) => Number(part))
  return parts.length === 4 && parts.every((part) => Number.isInteger(part) && part >= 0 && part <= 255)
    ? parts
    : null
}

function isBlockedIpv4(parts: number[]): boolean {
  const [a, b, c] = parts
  if (a === 0) return true // "this" network / unspecified
  if (a === 10) return true // RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true // CGNAT
  if (a === 127) return true // loopback
  if (a === 169 && b === 254) return true // link-local (cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true // RFC1918
  if (a === 192 && b === 0) return true // IETF assignments / TEST-NET-1
  if (a === 192 && b === 88 && c === 99) return true // 6to4 relay anycast
  if (a === 192 && b === 168) return true // RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true // benchmarking
  if (a === 198 && b === 51 && c === 100) return true // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true // TEST-NET-3
  if (a >= 224) return true // multicast, reserved, broadcast
  return false
}

function expandIpv6(ip: string): number[] | null {
  let address = ip.toLowerCase()
  const zoneIndex = address.indexOf("%")
  if (zoneIndex >= 0) address = address.slice(0, zoneIndex)

  // Oxiridagi IPv4 qismi (masalan ::ffff:127.0.0.1) → ikki hextet
  const lastColon = address.lastIndexOf(":")
  const lastPart = address.slice(lastColon + 1)
  if (lastPart.includes(".")) {
    const v4 = parseIpv4(lastPart)
    if (!v4) return null
    address =
      address.slice(0, lastColon + 1) +
      ((v4[0] << 8) | v4[1]).toString(16) +
      ":" +
      ((v4[2] << 8) | v4[3]).toString(16)
  }

  const halves = address.split("::")
  if (halves.length > 2) return null
  const head = halves[0] ? halves[0].split(":") : []
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : []

  let groups: string[]
  if (halves.length === 2) {
    const missing = 8 - head.length - tail.length
    if (missing < 1) return null
    groups = [...head, ...Array.from({ length: missing }, () => "0"), ...tail]
  } else {
    groups = head
  }

  if (groups.length !== 8) return null
  const hextets = groups.map((group) => (/^[0-9a-f]{1,4}$/.test(group) ? parseInt(group, 16) : Number.NaN))
  return hextets.some((value) => Number.isNaN(value)) ? null : hextets
}

function ipv4FromHextets(high: number, low: number): number[] {
  return [(high >> 8) & 0xff, high & 0xff, (low >> 8) & 0xff, low & 0xff]
}

function isBlockedIpv6(h: number[]): boolean {
  const zeros = (from: number, to: number) => h.slice(from, to).every((value) => value === 0)

  // ::ffff:a.b.c.d (IPv4-mapped) — ichidagi IPv4 bo'yicha tekshiriladi
  if (zeros(0, 5) && h[5] === 0xffff) return isBlockedIpv4(ipv4FromHextets(h[6], h[7]))
  // ::ffff:0:a.b.c.d (IPv4-translated)
  if (zeros(0, 4) && h[4] === 0xffff && h[5] === 0) return isBlockedIpv4(ipv4FromHextets(h[6], h[7]))
  // ::, ::1 va eskirgan IPv4-compatible ::a.b.c.d
  if (zeros(0, 6)) return true
  // NAT64 64:ff9b::/96 — ichidagi IPv4 bo'yicha
  if (h[0] === 0x64 && h[1] === 0xff9b && zeros(2, 6)) return isBlockedIpv4(ipv4FromHextets(h[6], h[7]))
  // NAT64 local-use 64:ff9b:1::/48
  if (h[0] === 0x64 && h[1] === 0xff9b && h[2] === 1) return true
  // 6to4 2002::/16 — ichidagi IPv4 bo'yicha
  if (h[0] === 0x2002) return isBlockedIpv4(ipv4FromHextets(h[1], h[2]))
  // Teredo 2001::/32 va dokumentatsiya 2001:db8::/32
  if (h[0] === 0x2001 && (h[1] === 0 || h[1] === 0x0db8)) return true
  // ULA fc00::/7, link-local fe80::/10, site-local fec0::/10, multicast ff00::/8
  if ((h[0] & 0xfe00) === 0xfc00) return true
  if ((h[0] & 0xffc0) === 0xfe80) return true
  if ((h[0] & 0xffc0) === 0xfec0) return true
  if ((h[0] & 0xff00) === 0xff00) return true
  // Faqat global unicast (2000::/3) ruxsat etiladi
  if ((h[0] & 0xe000) !== 0x2000) return true
  return false
}

/**
 * Manzil xususiy/ichki tarmoqqa tegishlimi (loopback, RFC1918, link-local, ULA, CGNAT,
 * multicast, unspecified, IPv4-mapped/NAT64/6to4 orqali yashirilgan ichki IPv4).
 * Tanib bo'lmaydigan qiymat — bloklanadi (fail closed).
 */
export function isBlockedIpAddress(ip: string): boolean {
  const normalized = normalizeHost(ip)
  if (!normalized) return true

  const family = net.isIP(normalized)
  if (family === 4) {
    const parts = parseIpv4(normalized)
    return parts ? isBlockedIpv4(parts) : true
  }
  if (family === 6) {
    const hextets = expandIpv6(normalized)
    return hextets ? isBlockedIpv6(hextets) : true
  }
  return true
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

export type WebhookUrlValidationResult = { ok: true; url: URL } | { ok: false; error: string }

/**
 * Statik URL tekshiruvi (obuna yaratish/yangilash va yetkazishdan oldin).
 * DNS bo'yicha yakuniy tekshiruv ulanish vaqtida `createSafeWebhookLookup` orqali.
 */
export function validateWebhookTargetUrl(rawUrl: string): WebhookUrlValidationResult {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return { ok: false, error: "Webhook manzili noto'g'ri" }
  }

  const allowInsecure = process.env.WEBHOOK_ALLOW_INSECURE === "true"
  if (parsed.protocol !== "https:" && !(allowInsecure && parsed.protocol === "http:")) {
    return { ok: false, error: "Webhook manzili https:// bilan boshlanishi kerak" }
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: "Webhook manzilida login yoki parol bo'lmasligi kerak" }
  }

  const host = normalizeHost(parsed.hostname)
  if (isBlockedHostname(host) || (net.isIP(host) && isBlockedIpAddress(host))) {
    return { ok: false, error: "Ichki yoki mahalliy tarmoq manziliga webhook yuborib bo'lmaydi" }
  }

  return { ok: true, url: parsed }
}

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
    if (!retryable || delivery.attempt >= delivery.maxAttempts) {
      const failure: WebhookLastFailure = { at: new Date().toISOString(), error }
      await setCache(webhookLastFailureKey(delivery.subscriptionId), failure, WEBHOOK_LAST_FAILURE_TTL_SECONDS)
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
