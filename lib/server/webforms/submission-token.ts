import crypto from "node:crypto"

import { deleteWithCache, getWithCache, invalidateLocalCacheKey, redis, setWithCache } from "@/lib/server/redis"

interface SubmissionTokenPayload {
  webformId: string
  origin: string
  userAgentHash: string
  cookieHash: string
  ipHash: string
  nonce: string
  issuedAt: number
  expiresAt: number
}

interface CreateSubmissionTokenInput {
  webformId: string
  origin: string
  userAgent: string | null
  cookieValue: string
  ipAddress: string
  now?: number
  ttlMs?: number
}

interface ValidateSubmissionTokenInput {
  token: string
  webformId: string
  origin: string
  userAgent: string | null
  cookieValue: string
  ipAddress: string
  now?: number
  minAgeMs?: number
}

const DEFAULT_TOKEN_TTL_MS = 15 * 60 * 1000
const NONCE_KEY_PREFIX = "webform:submission-token"

function getSubmissionTokenSecret(): string {
  const secret = process.env.WEBFORM_SUBMISSION_SECRET || process.env.SESSION_SECRET
  if (!secret || secret.trim().length < 16) {
    throw new Error("WEBFORM_SUBMISSION_SECRET or SESSION_SECRET must be configured")
  }
  return secret
}

function hashUserAgent(userAgent: string | null): string {
  return crypto
    .createHash("sha256")
    .update((userAgent ?? "unknown-user-agent").trim())
    .digest("hex")
    .slice(0, 24)
}

function hashCookie(cookieValue: string): string {
  return crypto
    .createHash("sha256")
    .update(cookieValue.trim())
    .digest("hex")
    .slice(0, 24)
}

function hashIpAddress(ipAddress: string): string {
  return crypto
    .createHash("sha256")
    .update(ipAddress.trim())
    .digest("hex")
    .slice(0, 24)
}

function encodePayload(payload: SubmissionTokenPayload): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url")
}

function decodePayload(encoded: string): SubmissionTokenPayload | null {
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as Partial<SubmissionTokenPayload>

    if (
      typeof parsed.webformId !== "string" ||
      typeof parsed.origin !== "string" ||
      typeof parsed.userAgentHash !== "string" ||
      typeof parsed.cookieHash !== "string" ||
      typeof parsed.ipHash !== "string" ||
      typeof parsed.nonce !== "string" ||
      typeof parsed.issuedAt !== "number" ||
      typeof parsed.expiresAt !== "number"
    ) {
      return null
    }

    return {
      webformId: parsed.webformId,
      origin: parsed.origin,
      userAgentHash: parsed.userAgentHash,
      cookieHash: parsed.cookieHash,
      ipHash: parsed.ipHash,
      nonce: parsed.nonce,
      issuedAt: parsed.issuedAt,
      expiresAt: parsed.expiresAt,
    }
  } catch {
    return null
  }
}

function signPayload(encodedPayload: string): string {
  return crypto.createHmac("sha256", getSubmissionTokenSecret()).update(encodedPayload).digest("base64url")
}

function secureEquals(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left)
  const rightBuffer = Buffer.from(right)

  if (leftBuffer.length !== rightBuffer.length) {
    return false
  }

  return crypto.timingSafeEqual(leftBuffer, rightBuffer)
}

function buildNonceKey(webformId: string, nonce: string): string {
  return `${NONCE_KEY_PREFIX}:${webformId}:${nonce}`
}

async function storeNonce(webformId: string, nonce: string, ttlMs: number): Promise<void> {
  const ttlSeconds = Math.max(1, Math.ceil(ttlMs / 1000))
  await setWithCache(buildNonceKey(webformId, nonce), nonce, {
    ex: ttlSeconds,
    localTtl: ttlMs,
  })
}

async function consumeNonce(webformId: string, nonce: string): Promise<boolean> {
  const key = buildNonceKey(webformId, nonce)
  const script = `
    local current = redis.call("GET", KEYS[1])
    if current == ARGV[1] then
      return redis.call("DEL", KEYS[1])
    end
    return 0
  `

  try {
    const result = await redis.eval(script, [key], [nonce])
    invalidateLocalCacheKey(key)
    return result === 1 || result === "1"
  } catch {
    const current = await getWithCache<string>(key)
    if (current !== nonce) {
      return false
    }

    await deleteWithCache(key)
    return true
  }
}

export function createWebformSubmissionCookieValue(): string {
  return crypto.randomBytes(18).toString("base64url")
}

export function getWebformSubmissionCookieName(webformId: string): string {
  return `wf_submit_${webformId.replace(/[^a-zA-Z0-9_-]/g, "_")}`
}

export async function createWebformSubmissionToken(input: CreateSubmissionTokenInput): Promise<string> {
  const now = input.now ?? Date.now()
  const ttlMs = input.ttlMs ?? DEFAULT_TOKEN_TTL_MS
  const nonce = crypto.randomBytes(16).toString("hex")

  const payload: SubmissionTokenPayload = {
    webformId: input.webformId,
    origin: input.origin,
    userAgentHash: hashUserAgent(input.userAgent),
    cookieHash: hashCookie(input.cookieValue),
    ipHash: hashIpAddress(input.ipAddress),
    nonce,
    issuedAt: now,
    expiresAt: now + ttlMs,
  }

  await storeNonce(input.webformId, nonce, ttlMs)

  const encodedPayload = encodePayload(payload)
  const signature = signPayload(encodedPayload)
  return `${encodedPayload}.${signature}`
}

export async function validateWebformSubmissionToken(input: ValidateSubmissionTokenInput): Promise<boolean> {
  const parts = input.token.split(".")
  if (parts.length !== 2) {
    return false
  }

  const [encodedPayload, providedSignature] = parts
  if (!encodedPayload || !providedSignature) {
    return false
  }

  const expectedSignature = signPayload(encodedPayload)
  if (!secureEquals(providedSignature, expectedSignature)) {
    return false
  }

  const payload = decodePayload(encodedPayload)
  if (!payload) {
    return false
  }

  const now = input.now ?? Date.now()
  if (payload.expiresAt < now) {
    return false
  }

  const minimumTokenAgeMs = input.minAgeMs ?? Number(process.env.WEBFORM_SUBMISSION_MIN_AGE_MS || "1200")
  if (minimumTokenAgeMs > 0 && now - payload.issuedAt < minimumTokenAgeMs) {
    return false
  }

  if (
    payload.webformId === input.webformId &&
    payload.origin === input.origin &&
    payload.userAgentHash === hashUserAgent(input.userAgent) &&
    payload.cookieHash === hashCookie(input.cookieValue) &&
    payload.ipHash === hashIpAddress(input.ipAddress)
  ) {
    return consumeNonce(payload.webformId, payload.nonce)
  }

  return false
}
