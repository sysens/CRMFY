/**
 * Utel REST API client
 * Docs: https://udocs.utel.uz/api/
 *
 * Auth: Bearer token from POST /auth/login (token doesn't expire)
 * Base URL: https://api.<subdomain>.utel.uz/api/v1
 */

import { logger } from "@/lib/server/logger"
import {
  assertSafeOutboundUrl,
  OutboundUrlBlockedError,
  type AssertSafeOutboundUrlOptions,
} from "@/lib/server/telephony/ssrf-guard"
import {
  isRejectedUtelLogin,
  UtelApiError,
  type UtelApiResponseBody,
  type UtelCallHistoryFilters,
  type UtelCallHistoryResponse,
  type UtelLoginResponse,
  type UtelPsUserListResponse,
  type UtelPsUserResource,
  type UtelWebhookConfig,
  type UtelWebhookConfigEvent,
  type UtelWebhookListResponse,
} from "./types"

const DEFAULT_TIMEOUT_MS = 15_000
const UNEXPECTED_RESPONSE = "Utel kutilmagan javob qaytardi. Birozdan keyin qayta urinib ko'ring."

type UtelRequestBody = object | readonly object[]

function buildApiUrl(subdomain: string): string {
  const clean = subdomain.replace(/[^a-z0-9]/gi, "")
  return `https://api.${clean}.utel.uz/api/v1`
}

function buildDomainFromSubdomain(subdomain: string): string {
  const clean = subdomain.replace(/[^a-z0-9]/gi, "")
  return `${clean}.utel.uz`
}

export function deriveUtelEndpoints(subdomain: string): {
  apiBaseUrl: string
  domain: string
} {
  return {
    apiBaseUrl: buildApiUrl(subdomain),
    domain: buildDomainFromSubdomain(subdomain),
  }
}

async function utelFetch<T>(input: {
  apiBaseUrl: string
  path: string
  method: "GET" | "POST" | "PUT" | "DELETE"
  token?: string
  body?: UtelRequestBody
  query?: Record<string, string | number | undefined>
  timeoutMs?: number
}): Promise<T> {
  const url = new URL(input.path.replace(/^\/+/, ""), `${input.apiBaseUrl.replace(/\/+$/, "")}/`)
  if (input.query) {
    for (const [k, v] of Object.entries(input.query)) {
      if (v !== undefined && v !== null) url.searchParams.set(k, String(v))
    }
  }

  const headers: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/json",
  }
  if (input.token) {
    headers["Authorization"] = `Bearer ${input.token}`
  }

  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), input.timeoutMs ?? DEFAULT_TIMEOUT_MS)

  try {
    const response = await fetch(url, {
      method: input.method,
      headers,
      body: input.body ? JSON.stringify(input.body) : undefined,
      signal: controller.signal,
    })

    const text = await response.text()
    let parsed: UtelApiResponseBody = null
    try {
      parsed = text ? (JSON.parse(text) as UtelApiResponseBody) : null
    } catch {
      // non-JSON response, keep as null
    }

    if (!response.ok) {
      // Surface server's error body for debugging (e.g. 422 validation errors)
      const errorDetail =
        parsed && typeof parsed === "object"
          ? JSON.stringify(parsed).slice(0, 500)
          : String(text).slice(0, 500)
      throw new UtelApiError(
        response.status,
        `Utel API ${input.method} ${input.path} failed: ${response.status} ${response.statusText} — ${errorDetail}`,
        parsed ?? text,
      )
    }

    return parsed as T
  } catch (error) {
    if (error instanceof UtelApiError) throw error
    if (error instanceof Error && error.name === "AbortError") {
      throw new UtelApiError(0, `Utel API ${input.path} timed out after ${input.timeoutMs ?? DEFAULT_TIMEOUT_MS}ms`)
    }
    const message = error instanceof Error ? error.message : String(error)
    throw new UtelApiError(0, `Utel API ${input.path} network error: ${message}`)
  } finally {
    clearTimeout(timeoutId)
  }
}

// ============================================
// AUTH
// ============================================

/** Login with email/password — returns access token (does not expire) */
export async function utelLogin(input: {
  apiBaseUrl: string
  email: string
  password: string
}): Promise<{ accessToken: string }> {
  const response = await utelFetch<UtelLoginResponse>({
    apiBaseUrl: input.apiBaseUrl,
    path: "auth/login",
    method: "POST",
    body: { email: input.email, password: input.password },
  })

  const token = response?.result?.access_token
  if (!token) {
    throw new UtelApiError(0, "Utel login returned no access_token", JSON.stringify(response))
  }
  return { accessToken: token }
}

/** Logout — revokes token */
export async function utelLogout(input: { apiBaseUrl: string; token: string }): Promise<void> {
  try {
    await utelFetch<UtelApiResponseBody>({
      apiBaseUrl: input.apiBaseUrl,
      path: "auth/logout",
      method: "POST",
      token: input.token,
    })
  } catch (error) {
    logger.warn({ err: error }, "[utel] logout failed (ignorable)")
  }
}

// ============================================
// WEBHOOKS configuration
// ============================================

/** GET /integration/webhook — list configured webhooks */
export async function utelListWebhooks(input: {
  apiBaseUrl: string
  token: string
}): Promise<UtelWebhookConfig[]> {
  const response = await utelFetch<UtelWebhookListResponse>({
    apiBaseUrl: input.apiBaseUrl,
    path: "integration/webhook",
    method: "GET",
    token: input.token,
  })

  const webhooks = Array.isArray(response) ? response : response?.result === undefined ? response?.data : response.result
  if (webhooks === null) return []
  // PUT ro'yxatni to'liq almashtiradi: notanish javobni "bo'sh" deb olsak, mijozning boshqa webhook'lari o'chib ketadi.
  if (!Array.isArray(webhooks)) throw new UtelApiError(0, "Utel webhook list response has an unexpected format")
  return webhooks
}

/**
 * PUT /integration/webhook — REPLACES all webhooks
 * Per Utel docs: body is a bare array (not wrapped in {data: ...}),
 * each webhook object has individual boolean fields per event.
 */
export async function utelSetWebhooks(input: {
  apiBaseUrl: string
  token: string
  webhooks: UtelWebhookConfig[]
}): Promise<void> {
  // Normalize: ensure every event field has explicit boolean (Utel may require all 7 fields)
  const normalized = input.webhooks.map(normalizeWebhookForUtel)
  await utelFetch<UtelApiResponseBody>({
    apiBaseUrl: input.apiBaseUrl,
    path: "integration/webhook",
    method: "PUT",
    token: input.token,
    body: normalized, // bare array per Utel API
  })
}

/** Ensure all 7 event flags are present (true/false) — Utel validation requires this */
function normalizeWebhookForUtel(w: UtelWebhookConfig): UtelWebhookConfig {
  return {
    url: w.url,
    call_started: Boolean(w.call_started),
    call_ended: Boolean(w.call_ended),
    dial_started: Boolean(w.dial_started),
    dial_answered: Boolean(w.dial_answered),
    dial_ended: Boolean(w.dial_ended),
    call_transferred: Boolean(w.call_transferred),
    call_saved: Boolean(w.call_saved),
  }
}

/** Build a webhook config with given URL and selected events as flat booleans */
export function buildWebhookConfig(input: {
  url: string
  events: UtelWebhookConfigEvent[]
}): UtelWebhookConfig {
  const enabled = new Set(input.events)
  return normalizeWebhookForUtel({
    url: input.url,
    call_started: enabled.has("call_started"),
    call_ended: enabled.has("call_ended"),
    dial_started: enabled.has("dial_started"),
    dial_answered: enabled.has("dial_answered"),
    dial_ended: enabled.has("dial_ended"),
    call_transferred: enabled.has("call_transferred"),
    call_saved: enabled.has("call_saved"),
  })
}

// ============================================
// CALL HISTORY
// ============================================

export async function utelGetCallHistory(input: {
  apiBaseUrl: string
  token: string
  filters?: UtelCallHistoryFilters
}): Promise<UtelCallHistoryResponse> {
  const response = await utelFetch<UtelCallHistoryResponse | null>({
    apiBaseUrl: input.apiBaseUrl,
    path: "call-history",
    method: "GET",
    token: input.token,
    query: input.filters,
  })
  if (!Array.isArray(response?.data) || !response.meta) throw new UtelApiError(0, UNEXPECTED_RESPONSE)
  return response
}

// ============================================
// EXTENSIONS / USERS
// ============================================

export async function utelListPsUsers(input: {
  apiBaseUrl: string
  token: string
}): Promise<UtelPsUserResource[]> {
  const response = await utelFetch<UtelPsUserListResponse | null>({
    apiBaseUrl: input.apiBaseUrl,
    path: "ats/ps-user",
    method: "GET",
    token: input.token,
  })

  const users = Array.isArray(response) ? response : (response?.result ?? response?.data)
  if (!Array.isArray(users)) throw new UtelApiError(0, UNEXPECTED_RESPONSE)
  return users
}

// ============================================
// RECORDING download
// ============================================

export const UTEL_RECORDING_MAX_BYTES = 50 * 1024 * 1024
const UTEL_RECORDING_DEFAULT_TIMEOUT_MS = 60_000
const UTEL_RECORDING_MAX_REDIRECTS = 3

/** Known audio extensions -> canonical content type (used only for octet-stream responses). */
const UTEL_RECORDING_AUDIO_EXTENSIONS: Record<string, string> = {
  wav: "audio/wav",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  flac: "audio/flac",
}

/** Recording URL'lari faqat Utel hostlaridan (utel.uz va uning subdomenlari) olinadi. */
export function isAllowedUtelRecordingHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.+$/, "")
  return host === "utel.uz" || host.endsWith(".utel.uz")
}

function audioContentTypeFromUrl(url: URL): string | null {
  const ext = url.pathname.toLowerCase().match(/\.([a-z0-9]{2,5})$/)?.[1]
  if (!ext || !Object.prototype.hasOwnProperty.call(UTEL_RECORDING_AUDIO_EXTENSIONS, ext)) return null
  return UTEL_RECORDING_AUDIO_EXTENSIONS[ext]
}

/**
 * Accept only audio/* responses. A generic binary type (or none) is accepted only when the
 * URL path has a known audio extension; anything else (HTML, JSON, images ...) is rejected
 * because the file is re-published from a public bucket.
 */
export function resolveUtelRecordingContentType(headerValue: string | null, url: URL): string | null {
  const mime = (headerValue ?? "").split(";")[0]?.trim().toLowerCase() ?? ""
  if (/^audio\/[a-z0-9.+-]+$/.test(mime)) return mime
  if (!mime || mime === "application/octet-stream" || mime === "binary/octet-stream") {
    return audioContentTypeFromUrl(url)
  }
  return null
}

export function recordingFileExtension(contentType: string): string {
  const type = contentType.toLowerCase()
  if (type.includes("mpeg") || type.includes("mp3")) return "mp3"
  if (type.includes("ogg") || type.includes("opus")) return "ogg"
  if (type.includes("mp4") || type.includes("m4a")) return "m4a"
  if (type.includes("aac")) return "aac"
  if (type.includes("flac")) return "flac"
  return "wav"
}

async function assertRecordingUrl(
  rawUrl: string | URL,
  urlRules: AssertSafeOutboundUrlOptions,
): Promise<URL> {
  try {
    return await assertSafeOutboundUrl(rawUrl, urlRules)
  } catch (error) {
    if (error instanceof OutboundUrlBlockedError) {
      throw new UtelApiError(0, `Recording URL rejected: ${error.reason}`)
    }
    throw error
  }
}

async function readRecordingBodyWithLimit(response: Response, maxBytes: number): Promise<Buffer> {
  if (!response.body) return Buffer.alloc(0)
  const reader = response.body.getReader()
  const chunks: Buffer[] = []
  let totalBytes = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      totalBytes += value.byteLength
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {})
        throw new UtelApiError(0, `Recording exceeds ${maxBytes} bytes`)
      }
      chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength))
    }
  } finally {
    try {
      reader.releaseLock()
    } catch {
      // reader may already be released after cancel()
    }
  }
  return Buffer.concat(chunks, totalBytes)
}

/**
 * Download recording from Utel storage URL.
 * The recorded_file_url returned by call-history is typically a Bearer-authed HTTPS URL
 * on the Utel storage server.
 *
 * SSRF himoyasi: URL (va har bir redirect hop) https + *.utel.uz + public IP bo'lishi shart,
 * shuning uchun Bearer token hech qachon boshqa hostga yuborilmaydi. Hajm 50MB bilan cheklangan
 * (Content-Length va real o'qilgan baytlar), faqat audio kontent qabul qilinadi.
 */
export function utelDownloadRecording(input: {
  recordingUrl: string
  token: string
  timeoutMs?: number
  maxBytes?: number
}): Promise<{ buffer: Buffer; contentType: string }> {
  return downloadRecordingAudio({
    ...input,
    urlRules: { allowedProtocols: ["https:"], isHostAllowed: isAllowedUtelRecordingHost },
  })
}

/**
 * Boshqa ATS (SIP, Sipuni) yozuvi: hosti oldindan ma'lum emas, shuning uchun hech qanday token yuborilmaydi.
 * Ichki tarmoq manzillari, hajm va kontent turi Utel yozuvlaridagi kabi tekshiriladi.
 */
export function downloadPublicRecording(recordingUrl: string): Promise<{ buffer: Buffer; contentType: string }> {
  return downloadRecordingAudio({ recordingUrl, urlRules: {} })
}

async function downloadRecordingAudio(input: {
  recordingUrl: string
  urlRules: AssertSafeOutboundUrlOptions
  token?: string
  timeoutMs?: number
  maxBytes?: number
}): Promise<{ buffer: Buffer; contentType: string }> {
  const maxBytes = input.maxBytes ?? UTEL_RECORDING_MAX_BYTES
  const timeoutMs = input.timeoutMs ?? UTEL_RECORDING_DEFAULT_TIMEOUT_MS
  const signal = AbortSignal.timeout(timeoutMs)

  try {
    let currentUrl = await assertRecordingUrl(input.recordingUrl, input.urlRules)

    for (let redirects = 0; ; redirects += 1) {
      const response = await fetch(currentUrl, {
        method: "GET",
        headers: {
          ...(input.token ? { Authorization: `Bearer ${input.token}` } : {}),
          Accept: "audio/*, application/octet-stream;q=0.5",
        },
        redirect: "manual",
        signal,
      })

      if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel().catch(() => {})
        const location = response.headers.get("location")
        if (!location || redirects >= UTEL_RECORDING_MAX_REDIRECTS) {
          throw new UtelApiError(response.status, "Recording download failed: redirect not allowed")
        }
        // Redirect target is re-validated by the same URL rules before the request (and token) is sent again.
        currentUrl = await assertRecordingUrl(new URL(location, currentUrl), input.urlRules)
        continue
      }

      if (!response.ok) {
        await response.body?.cancel().catch(() => {})
        throw new UtelApiError(
          response.status,
          `Recording download failed: ${response.status} ${response.statusText}`,
        )
      }

      const contentType = resolveUtelRecordingContentType(response.headers.get("content-type"), currentUrl)
      if (!contentType) {
        await response.body?.cancel().catch(() => {})
        throw new UtelApiError(0, "Recording has unsupported content type")
      }

      const declaredLength = Number(response.headers.get("content-length") ?? Number.NaN)
      if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
        await response.body?.cancel().catch(() => {})
        throw new UtelApiError(0, `Recording exceeds ${maxBytes} bytes`)
      }

      const buffer = await readRecordingBodyWithLimit(response, maxBytes)
      if (buffer.length === 0) {
        throw new UtelApiError(0, "Recording is empty")
      }
      return { buffer, contentType }
    }
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new UtelApiError(0, `Recording download timed out after ${timeoutMs}ms`)
    }
    throw error
  }
}

// ============================================
// CONNECTION TEST
// ============================================

/** Verify credentials by attempting login. Returns token on success. */
export async function utelTestConnection(input: {
  subdomain: string
  email: string
  password: string
}): Promise<{ ok: true; accessToken: string; apiBaseUrl: string; domain: string } | { ok: false; error: string }> {
  const { apiBaseUrl, domain } = deriveUtelEndpoints(input.subdomain)
  try {
    const { accessToken } = await utelLogin({
      apiBaseUrl,
      email: input.email,
      password: input.password,
    })
    return { ok: true, accessToken, apiBaseUrl, domain }
  } catch (error) {
    // Javob tanasida token bo'lishi mumkin: faqat xato matni yoziladi.
    logger.warn({ domain, reason: error instanceof Error ? error.message : String(error) }, "[utel] connection test failed")
    return {
      ok: false,
      error: isRejectedUtelLogin(error)
        ? "Utel login yoki parolni qabul qilmadi. Email va parolni tekshirib, qayta urinib ko'ring."
        : "Utel serveriga ulanib bo'lmadi. Subdomenni tekshirib, qayta urinib ko'ring.",
    }
  }
}
