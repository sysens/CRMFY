import crypto from "node:crypto"

interface SubmissionTokenPayload {
  webformId: string
  origin: string
  userAgentHash: string
  issuedAt: number
  expiresAt: number
}

interface CreateSubmissionTokenInput {
  webformId: string
  origin: string
  userAgent: string | null
  now?: number
  ttlMs?: number
}

interface ValidateSubmissionTokenInput {
  token: string
  webformId: string
  origin: string
  userAgent: string | null
  now?: number
}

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
      typeof parsed.issuedAt !== "number" ||
      typeof parsed.expiresAt !== "number"
    ) {
      return null
    }

    return {
      webformId: parsed.webformId,
      origin: parsed.origin,
      userAgentHash: parsed.userAgentHash,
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

export function createWebformSubmissionToken(input: CreateSubmissionTokenInput): string {
  const now = input.now ?? Date.now()
  const ttlMs = input.ttlMs ?? 15 * 60 * 1000

  const payload: SubmissionTokenPayload = {
    webformId: input.webformId,
    origin: input.origin,
    userAgentHash: hashUserAgent(input.userAgent),
    issuedAt: now,
    expiresAt: now + ttlMs,
  }

  const encodedPayload = encodePayload(payload)
  const signature = signPayload(encodedPayload)
  return `${encodedPayload}.${signature}`
}

export function validateWebformSubmissionToken(input: ValidateSubmissionTokenInput): boolean {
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

  return (
    payload.webformId === input.webformId &&
    payload.origin === input.origin &&
    payload.userAgentHash === hashUserAgent(input.userAgent)
  )
}
