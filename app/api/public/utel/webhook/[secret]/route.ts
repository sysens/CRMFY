/**
 * Utel webhook receiver
 * URL pattern: /api/public/utel/webhook/<webhookSecret>
 *
 * The <webhookSecret> in URL identifies the workspace's UtelAccount.
 * Each workspace generates its own secret when connecting Utel.
 *
 * Utel docs require: respond 2xx within 10 seconds.
 */

import { NextRequest, NextResponse } from "next/server"

import { logger } from "@/lib/server/logger"
import { captureError } from "@/lib/server/monitoring"
import { protectWebhookRequest } from "@/lib/server/webhook-security"
import { normalizeUtelDomain } from "@/lib/server/utel/payload"
import { processUtelWebhook, resolveUtelAccountBySecret } from "@/lib/server/utel/webhook-handler"
import type { UtelWebhookPayload } from "@/lib/server/utel/types"

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ secret: string }> },
) {
  const { secret } = await params
  if (!secret || secret.length < 8) {
    return NextResponse.json({ error: "Invalid secret" }, { status: 404 })
  }

  // Protection: rate limit + body size cap
  const protectionResponse = await protectWebhookRequest(req, {
    provider: "utel",
    maxBodyBytes: 64 * 1024,
    maxRequests: 600, // calls can burst (call_started, dial_started, dial_answered all close together)
    windowSeconds: 60,
  })
  if (protectionResponse) return protectionResponse

  // Resolve UtelAccount(s) by webhook secret
  const accounts = await resolveUtelAccountBySecret(secret)
  if (!accounts || accounts.length === 0) {
    // 404 reveals nothing — secret-orqali fishing'dan himoya
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }

  // Parse payload
  const rawPayload = (await req.json().catch(() => null)) as UtelWebhookPayload | null
  if (!rawPayload || typeof rawPayload !== "object" || !rawPayload.data) {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 })
  }

  // If multiple accounts share the secret (rare), pick by domain match
  const payloadDomain = normalizeUtelDomain(rawPayload.data?.domain) ?? ""
  const account =
    accounts.length === 1
      ? accounts[0]
      : accounts.find((a) => normalizeUtelDomain(a.domain) === payloadDomain) ?? null

  if (!account) {
    logger.warn(
      { payloadDomain, candidateCount: accounts.length },
      "[utel] webhook: no account matches payload domain",
    )
    return NextResponse.json({ error: "Account not found for domain" }, { status: 404 })
  }

  if (account.channelAccount.status !== "active" && account.channelAccount.status !== "connected") {
    // Channel disconnected — accept but skip processing (don't return error to Utel)
    return NextResponse.json({ ok: true, skipped: true, reason: "channel_disconnected" })
  }

  try {
    const result = await processUtelWebhook({
      account: {
        id: account.id,
        workspaceId: account.workspaceId,
        channelAccountId: account.channelAccountId,
        domain: account.domain,
        apiBaseUrl: account.apiBaseUrl,
        accessTokenEncrypted: account.accessTokenEncrypted,
        defaultOwnerUserId: account.defaultOwnerUserId,
      },
      payload: rawPayload,
    })

    return NextResponse.json({ ok: true, ...result })
  } catch (error) {
    await captureError(error, {
      stage: "utel_webhook",
      workspaceId: account.workspaceId,
      eventName: rawPayload.data?.name,
    })
    logger.error(
      { err: error, workspaceId: account.workspaceId, eventName: rawPayload.data?.name },
      "[utel] webhook processing failed",
    )
    // Return 200 to prevent Utel from retrying — we logged the error for debugging
    return NextResponse.json({ ok: true, error: "internal_error" })
  }
}

// Some webhook senders test with GET first; respond OK
export async function GET() {
  return NextResponse.json({ ok: true, provider: "utel" })
}
