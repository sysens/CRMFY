import { createHash } from "node:crypto"

import { NextRequest, NextResponse } from "next/server"

import { isAuthorizedLoadTestRequest } from "@/lib/server/load-test-auth"
import { getIP, rateLimit } from "@/lib/server/rate-limit"

interface WebhookProtectionOptions {
  provider: string
  maxBodyBytes: number
  maxRequests: number
  windowSeconds: number
  /**
   * Tenant-scoped rate-limit key (for example a per-account path secret or a verified
   * account id). Provider webhook traffic (Meta, Telegram, Zernio ...) arrives from a small
   * set of shared provider IPs, so an IP-only bucket throttles every tenant together.
   * When provided, the bucket is keyed by a hash of this value instead of the client IP.
   */
  rateLimitKey?: string | null
  /**
   * What to do when the rate-limit backend (Redis) fails. Defaults to "allow": every
   * webhook route still enforces its own signature / secret verification, so failing open
   * here does not bypass authentication but avoids dropping provider deliveries.
   */
  onRateLimitError?: "allow" | "deny"
}

function hashRateLimitKey(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 32)
}

export async function protectWebhookRequest(
  req: NextRequest,
  options: WebhookProtectionOptions,
): Promise<NextResponse | null> {
  const contentLengthHeader = req.headers.get("content-length")
  const declaredContentLength = contentLengthHeader ? Number.parseInt(contentLengthHeader, 10) : null

  if (
    declaredContentLength !== null &&
    Number.isFinite(declaredContentLength) &&
    declaredContentLength > options.maxBodyBytes
  ) {
    return NextResponse.json({ error: "Payload too large" }, { status: 413 })
  }

  if (!isAuthorizedLoadTestRequest(req.headers)) {
    const scopedKey = options.rateLimitKey?.trim()
    const bucket = scopedKey ? `k:${hashRateLimitKey(scopedKey)}` : `ip:${getIP(req)}`
    const rateLimitResult = await rateLimit({
      key: `webhook:${options.provider}:${bucket}`,
      limit: options.maxRequests,
      windowSeconds: options.windowSeconds,
      onError: options.onRateLimitError ?? "allow",
    })

    if (!rateLimitResult.isAllowed) {
      return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 })
    }
  }

  return null
}

export type WebhookBodyReadResult =
  | { ok: true; text: string }
  | { ok: false; response: NextResponse }

/**
 * Reads the request body while enforcing the byte limit on the actual bytes received
 * (Content-Length can be absent, e.g. chunked transfer encoding, or untruthful).
 */
export async function readWebhookBodyWithLimit(
  req: Request,
  maxBodyBytes: number,
): Promise<WebhookBodyReadResult> {
  const body = req.body
  if (!body) {
    return { ok: true, text: "" }
  }

  const reader = body.getReader()
  const chunks: Buffer[] = []
  let totalBytes = 0

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue

      totalBytes += value.byteLength
      if (totalBytes > maxBodyBytes) {
        await reader.cancel().catch(() => {})
        return {
          ok: false,
          response: NextResponse.json({ error: "Payload too large" }, { status: 413 }),
        }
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

  return { ok: true, text: Buffer.concat(chunks, totalBytes).toString("utf8") }
}
