import { NextRequest, NextResponse } from "next/server"

import { isAuthorizedLoadTestRequest } from "@/lib/server/load-test-auth"
import { getIP, rateLimit } from "@/lib/server/rate-limit"

interface WebhookProtectionOptions {
  provider: string
  maxBodyBytes: number
  maxRequests: number
  windowSeconds: number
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
    const ip = getIP(req)
    const rateLimitResult = await rateLimit({
      key: `webhook:${options.provider}:${ip}`,
      limit: options.maxRequests,
      windowSeconds: options.windowSeconds,
      onError: "deny",
    })

    if (!rateLimitResult.isAllowed) {
      return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 })
    }
  }

  return null
}
