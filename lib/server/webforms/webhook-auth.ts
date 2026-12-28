/**
 * Webform webhook kirish nuqtasi uchun xavfsizlik yordamchilari:
 * - per-form secret yaratish / shifrlab saqlash / ochish
 * - `X-CRMFY-Signature: sha256=<hex>` (raw body HMAC-SHA256) yoki
 *   `Authorization: Bearer <secret>` ni timing-safe tekshirish
 * - `_redirect` ni faqat sozlangan successRedirectUrl origin'i bilan cheklash (open redirect himoyasi)
 * - raw body'ni bayt limiti bilan o'qish (imzo parse qilishdan oldin raw baytlar ustida hisoblanadi)
 */

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto"

import { encryptSecret, ensureDecrypted } from "@/lib/server/crypto"

export const WEBFORM_WEBHOOK_SIGNATURE_HEADER = "x-crmfy-signature"
export const WEBFORM_WEBHOOK_ID_HEADER = "x-crmfy-webhook-id"
export const WEBFORM_WEBHOOK_SIGNATURE_PREFIX = "sha256="
export const WEBFORM_WEBHOOK_MAX_BODY_BYTES = 256 * 1024
export const WEBFORM_WEBHOOK_ID_MAX_LENGTH = 200

const SHA256_HEX_LENGTH = 64
const SUCCESS_REDIRECT_URL_MAX_LENGTH = 2048

export type WebformWebhookAccessMode = "disabled" | "legacy" | "secret"

export interface WebformWebhookSecurityConfig {
  webhookEnabled: boolean
  webhookSecret: string | null
}

export type WebformWebhookVerificationResult =
  | { ok: true; method: "signature" | "bearer" }
  | { ok: false; reason: "missing_credentials" | "invalid_signature" | "invalid_token" }

type HeaderReader = {
  get(name: string): string | null
}

/** 32 bayt tasodifiy secret (base64url, ~43 belgi). */
export function generateWebformWebhookSecret(): string {
  return randomBytes(32).toString("base64url")
}

/** DB'da saqlash uchun secret'ni shifrlaydi (AES-256-GCM, SESSION_SECRET kaliti). */
export function encryptWebformWebhookSecret(secret: string): string {
  return encryptSecret(secret)
}

/** DB'dagi qiymatni ochadi; legacy (shifrlanmagan) qiymatlarni ham qabul qiladi. */
export function decryptWebformWebhookSecret(stored: string | null | undefined): string | null {
  if (!stored) return null
  const secret = ensureDecrypted(stored)
  return secret ? secret : null
}

export function resolveWebformWebhookAccessMode(config: WebformWebhookSecurityConfig): WebformWebhookAccessMode {
  if (!config.webhookEnabled) return "disabled"
  return config.webhookSecret ? "secret" : "legacy"
}

export function computeWebformWebhookSignature(secret: string, rawBody: Uint8Array): string {
  const digest = createHmac("sha256", secret).update(rawBody).digest("hex")
  return `${WEBFORM_WEBHOOK_SIGNATURE_PREFIX}${digest}`
}

function safeEqualHex(expectedHex: string, providedHex: string): boolean {
  if (expectedHex.length !== SHA256_HEX_LENGTH || providedHex.length !== SHA256_HEX_LENGTH) return false
  if (!/^[0-9a-f]+$/.test(providedHex)) return false
  return timingSafeEqual(Buffer.from(expectedHex, "hex"), Buffer.from(providedHex, "hex"))
}

/** Uzunlikni oshkor qilmaslik uchun ikkala qiymatni sha256 qilib solishtiradi. */
function safeEqualSecret(expected: string, provided: string): boolean {
  const expectedDigest = createHash("sha256").update(expected, "utf8").digest()
  const providedDigest = createHash("sha256").update(provided, "utf8").digest()
  return timingSafeEqual(expectedDigest, providedDigest)
}

function parseSignatureHeader(value: string | null): string | null {
  const trimmed = value?.trim()
  if (!trimmed) return null
  if (!trimmed.toLowerCase().startsWith(WEBFORM_WEBHOOK_SIGNATURE_PREFIX)) return ""
  return trimmed.slice(WEBFORM_WEBHOOK_SIGNATURE_PREFIX.length).trim().toLowerCase()
}

function parseBearerToken(value: string | null): string | null {
  const trimmed = value?.trim()
  if (!trimmed) return null
  const match = /^bearer\s+(.+)$/i.exec(trimmed)
  return match?.[1]?.trim() || ""
}

/**
 * Imzo yoki Bearer token'dan birortasi to'g'ri bo'lsa ruxsat beradi.
 * Imzo raw body baytlari ustida hisoblanadi — body parse qilinishidan oldin chaqiring.
 */
export function verifyWebformWebhookRequest(input: {
  headers: HeaderReader
  rawBody: Uint8Array
  secret: string
}): WebformWebhookVerificationResult {
  const providedSignature = parseSignatureHeader(input.headers.get(WEBFORM_WEBHOOK_SIGNATURE_HEADER))
  const providedToken = parseBearerToken(input.headers.get("authorization"))

  if (providedSignature === null && providedToken === null) {
    return { ok: false, reason: "missing_credentials" }
  }

  if (providedSignature !== null) {
    const expected = computeWebformWebhookSignature(input.secret, input.rawBody)
      .slice(WEBFORM_WEBHOOK_SIGNATURE_PREFIX.length)
    if (providedSignature && safeEqualHex(expected, providedSignature)) {
      return { ok: true, method: "signature" }
    }
  }

  if (providedToken !== null) {
    if (providedToken && safeEqualSecret(input.secret, providedToken)) {
      return { ok: true, method: "bearer" }
    }
    return { ok: false, reason: "invalid_token" }
  }

  return { ok: false, reason: "invalid_signature" }
}

function parseHttpUrl(value: string): URL | null {
  try {
    const url = new URL(value)
    if (url.protocol !== "https:" && url.protocol !== "http:") return null
    if (url.username || url.password) return null
    return url
  } catch {
    return null
  }
}

/**
 * Admin kiritgan successRedirectUrl'ni normalizatsiya qiladi.
 * Faqat absolute http(s) URL; bo'sh qiymat → null; noto'g'ri qiymat → undefined.
 */
export function normalizeSuccessRedirectUrl(value: string | null | undefined): string | null | undefined {
  if (value === null || value === undefined) return null
  const trimmed = value.trim()
  if (!trimmed) return null
  if (trimmed.length > SUCCESS_REDIRECT_URL_MAX_LENGTH) return undefined
  const url = parseHttpUrl(trimmed)
  return url ? url.toString() : undefined
}

/**
 * `_redirect` faqat formada sozlangan successRedirectUrl bilan bir xil origin'da bo'lsa qabul qilinadi.
 * Aks holda null qaytadi — chaqiruvchi redirect qilmasdan JSON javob qaytarishi kerak.
 */
export function resolveSafeWebhookRedirect(
  requested: string | null | undefined,
  configuredSuccessUrl: string | null | undefined
): string | null {
  const requestedValue = requested?.trim()
  const configuredValue = configuredSuccessUrl?.trim()
  if (!requestedValue || !configuredValue) return null
  if (requestedValue.length > SUCCESS_REDIRECT_URL_MAX_LENGTH) return null

  const configuredUrl = parseHttpUrl(configuredValue)
  const requestedUrl = parseHttpUrl(requestedValue)
  if (!configuredUrl || !requestedUrl) return null
  if (requestedUrl.origin !== configuredUrl.origin) return null

  return requestedUrl.toString()
}

export type RawBodyReadResult =
  | { ok: true; body: Buffer }
  | { ok: false; reason: "too_large" }

/** Body'ni haqiqiy baytlar bo'yicha limit bilan o'qiydi (Content-Length yolg'on/yo'q bo'lishi mumkin). */
export async function readRawBodyWithLimit(req: Request, maxBytes: number): Promise<RawBodyReadResult> {
  const declared = Number.parseInt(req.headers.get("content-length") ?? "", 10)
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { ok: false, reason: "too_large" }
  }

  const stream = req.body
  if (!stream) return { ok: true, body: Buffer.alloc(0) }

  const reader = stream.getReader()
  const chunks: Buffer[] = []
  let total = 0

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined)
        return { ok: false, reason: "too_large" }
      }
      chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength))
    }
  } finally {
    try {
      reader.releaseLock()
    } catch {
      // cancel() dan keyin lock allaqachon bo'shatilgan bo'lishi mumkin
    }
  }

  return { ok: true, body: Buffer.concat(chunks, total) }
}

/** Idempotency header'ini tekshiradi: yo'q → null, noto'g'ri → undefined. */
export function parseWebhookDeliveryId(value: string | null): string | null | undefined {
  if (value === null) return null
  const trimmed = value.trim()
  if (!trimmed) return null
  if (trimmed.length > WEBFORM_WEBHOOK_ID_MAX_LENGTH) return undefined
  if (!/^[\x21-\x7e]+$/.test(trimmed)) return undefined
  return trimmed
}
