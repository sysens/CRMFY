import crypto from "crypto"

import { getAppUrlBase } from "@/lib/server/app-url"
import { logger } from "@/lib/server/logger"
import { redis } from "@/lib/server/redis"

const TOKEN_VERSION = 1
const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 45
const OPEN_PIXEL_DATA =
  "R0lGODlhAQABAPAAAP///wAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw=="

export type EmailTrackingEventKind = "open" | "click"

export type EmailTrackingPayload = {
  version: number
  kind: EmailTrackingEventKind
  workspaceId: string
  dealId: string
  contactId: string | null
  eventId: string
  recipientHash: string
  targetUrl: string | null
  expiresAt: number
}

export type EmailTrackingTokenResult =
  | { valid: true; payload: EmailTrackingPayload }
  | { valid: false; reason: "malformed" | "signature" | "expired" }

export const emailTrackingPixel = Buffer.from(OPEN_PIXEL_DATA, "base64")

function getTrackingSecret(): string {
  const secret = process.env.EMAIL_TRACKING_SECRET || process.env.SESSION_SECRET
  if (!secret || secret.length < 16) {
    throw new Error("EMAIL_TRACKING_SECRET or SESSION_SECRET must be at least 16 characters")
  }
  return secret
}

function encodeBase64Url(input: string): string {
  return Buffer.from(input, "utf8").toString("base64url")
}

function decodeBase64Url(input: string): string {
  return Buffer.from(input, "base64url").toString("utf8")
}

function signPayload(encodedPayload: string): string {
  return crypto
    .createHmac("sha256", getTrackingSecret())
    .update(encodedPayload)
    .digest("base64url")
}

function createRecipientHash(recipient: string): string {
  return crypto
    .createHash("sha256")
    .update(recipient.trim().toLowerCase())
    .digest("hex")
}

function isString(value: string | number | null | undefined): value is string {
  return typeof value === "string" && value.length > 0
}

function parseTrackingPayload(value: Partial<EmailTrackingPayload>): EmailTrackingPayload | null {
  if (
    value.version !== TOKEN_VERSION ||
    (value.kind !== "open" && value.kind !== "click") ||
    !isString(value.workspaceId) ||
    !isString(value.dealId) ||
    !isString(value.eventId) ||
    !isString(value.recipientHash) ||
    typeof value.expiresAt !== "number"
  ) {
    return null
  }

  return {
    version: value.version,
    kind: value.kind,
    workspaceId: value.workspaceId,
    dealId: value.dealId,
    contactId: typeof value.contactId === "string" ? value.contactId : null,
    eventId: value.eventId,
    recipientHash: value.recipientHash,
    targetUrl: typeof value.targetUrl === "string" ? value.targetUrl : null,
    expiresAt: value.expiresAt,
  }
}

export function createEmailTrackingToken(input: {
  kind: EmailTrackingEventKind
  workspaceId: string
  dealId: string
  contactId: string | null
  recipient: string
  eventId?: string
  targetUrl?: string | null
}): string {
  const payload: EmailTrackingPayload = {
    version: TOKEN_VERSION,
    kind: input.kind,
    workspaceId: input.workspaceId,
    dealId: input.dealId,
    contactId: input.contactId,
    eventId: input.eventId ?? crypto.randomUUID(),
    recipientHash: createRecipientHash(input.recipient),
    targetUrl: input.targetUrl ?? null,
    expiresAt: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS,
  }
  const encodedPayload = encodeBase64Url(JSON.stringify(payload))
  return `${encodedPayload}.${signPayload(encodedPayload)}`
}

export function verifyEmailTrackingToken(token: string): EmailTrackingTokenResult {
  const [encodedPayload, signature] = token.split(".")
  if (!encodedPayload || !signature) {
    return { valid: false, reason: "malformed" }
  }

  const expectedSignature = signPayload(encodedPayload)
  const provided = Buffer.from(signature)
  const expected = Buffer.from(expectedSignature)
  if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
    return { valid: false, reason: "signature" }
  }

  try {
    const parsed = JSON.parse(decodeBase64Url(encodedPayload)) as Partial<EmailTrackingPayload>
    const payload = parseTrackingPayload(parsed)
    if (!payload) {
      return { valid: false, reason: "malformed" }
    }
    if (payload.expiresAt < Math.floor(Date.now() / 1000)) {
      return { valid: false, reason: "expired" }
    }
    return { valid: true, payload }
  } catch {
    return { valid: false, reason: "malformed" }
  }
}

export async function claimEmailTrackingEvent(payload: EmailTrackingPayload): Promise<boolean> {
  const key = [
    "email-tracking",
    payload.workspaceId,
    payload.dealId,
    payload.kind,
    payload.eventId,
  ].join(":")
  try {
    const result = await redis.set(key, "1", { ex: TOKEN_TTL_SECONDS, nx: true })
    return result === "OK"
  } catch (error) {
    logger.warn({ err: error, key }, "[email-tracking] Redis idempotency failed; event will be emitted")
    return true
  }
}

function isTrackableUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === "https:" || url.protocol === "http:"
  } catch {
    return false
  }
}

export function buildTrackedEmailHtml(input: {
  html: string
  workspaceId: string
  dealId: string
  contactId: string | null
  recipient: string
}): string {
  const baseUrl = getAppUrlBase()
  if (!baseUrl) {
    return input.html
  }

  const trackedLinks = input.html.replace(
    /href=(["'])(https?:\/\/[^"']+)\1/gi,
    (match: string, quote: string, rawHref: string) => {
      // HTML atributida & belgisi &amp; bo'lib yoziladi, yo'naltirishda esa haqiqiy manzil kerak.
      const href = rawHref.replace(/&amp;/gi, "&")
      if (!isTrackableUrl(href)) {
        return match
      }
      const token = createEmailTrackingToken({
        kind: "click",
        workspaceId: input.workspaceId,
        dealId: input.dealId,
        contactId: input.contactId,
        recipient: input.recipient,
        targetUrl: href,
      })
      return `href=${quote}${baseUrl}/api/public/email/click/${encodeURIComponent(token)}${quote}`
    }
  )

  const openToken = createEmailTrackingToken({
    kind: "open",
    workspaceId: input.workspaceId,
    dealId: input.dealId,
    contactId: input.contactId,
    recipient: input.recipient,
  })

  const pixel = `<img src="${baseUrl}/api/public/email/open/${encodeURIComponent(openToken)}" width="1" height="1" alt="" aria-hidden="true" style="display:none;border:0;outline:0;width:1px;height:1px" />`
  return `${trackedLinks}${pixel}`
}
