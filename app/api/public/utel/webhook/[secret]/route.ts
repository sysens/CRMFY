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
import { protectWebhookRequest, readWebhookBodyWithLimit } from "@/lib/server/webhook-security"
import { normalizeUtelDomain } from "@/lib/server/utel/payload"
import { processUtelWebhook, resolveUtelAccountBySecret } from "@/lib/server/utel/webhook-handler"
import { enqueueUtelWebhookRetry } from "@/lib/server/utel/webhook-retry"
import type { UtelWebhookPayload } from "@/lib/server/utel/types"

const UTEL_WEBHOOK_MAX_BODY_BYTES = 64 * 1024

function isActiveChannelStatus(status: string): boolean {
  return status === "active" || status === "connected"
}

function parseUtelPayload(text: string): UtelWebhookPayload | null {
  try {
    const parsed: unknown = JSON.parse(text)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null
    const data = (parsed as { data?: unknown }).data
    if (!data || typeof data !== "object" || Array.isArray(data)) return null
    return parsed as UtelWebhookPayload
  } catch {
    return null
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ secret: string }> },
) {
  const { secret } = await params
  if (!secret || secret.length < 8 || secret.length > 256) {
    return NextResponse.json({ error: "Invalid secret" }, { status: 404 })
  }

  // Protection: rate limit (tenant-scoped by path secret, not shared provider IP) + body size cap
  const protectionResponse = await protectWebhookRequest(req, {
    provider: "utel",
    maxBodyBytes: UTEL_WEBHOOK_MAX_BODY_BYTES,
    maxRequests: 600, // calls can burst (call_started, dial_started, dial_answered all close together)
    windowSeconds: 60,
    rateLimitKey: secret,
  })
  if (protectionResponse) return protectionResponse

  // Resolve UtelAccount(s) by webhook secret
  const accounts = await resolveUtelAccountBySecret(secret)
  if (!accounts || accounts.length === 0) {
    // 404 reveals nothing — secret-orqali fishing'dan himoya
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }

  // Parse payload (byte cap enforced on the actual bytes, not only Content-Length)
  const body = await readWebhookBodyWithLimit(req, UTEL_WEBHOOK_MAX_BODY_BYTES)
  if (!body.ok) return body.response
  const rawPayload = parseUtelPayload(body.text)
  if (!rawPayload) {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 })
  }

  // If multiple accounts share the secret (rare), pick by domain match — preferring a
  // non-disconnected channel (soft-disconnected rows are kept for call history).
  const payloadDomain = normalizeUtelDomain(rawPayload.data?.domain) ?? ""
  const candidates =
    accounts.length === 1
      ? accounts
      : accounts.filter((a) => normalizeUtelDomain(a.domain) === payloadDomain)
  const account = candidates.find((a) => isActiveChannelStatus(a.channelAccount.status)) ?? candidates[0] ?? null

  if (!account) {
    logger.warn(
      { payloadDomain, candidateCount: accounts.length },
      "[utel] webhook: no account matches payload domain",
    )
    return NextResponse.json({ error: "Account not found for domain" }, { status: 404 })
  }

  if (!isActiveChannelStatus(account.channelAccount.status)) {
    // Channel disconnected (incl. soft disconnect) — accept but skip processing (don't return error to Utel)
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
        defaultExtension: account.defaultExtension,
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
    try {
      await enqueueUtelWebhookRetry({ accountId: account.id, payload: rawPayload })
      return NextResponse.json({ ok: true, queued: true })
    } catch {
      // Event saqlanmadi ham, navbatga ham tushmadi: 2xx qaytarilsa Utel uni yetkazilgan deb hisoblaydi.
      return NextResponse.json({ error: "internal_error" }, { status: 500 })
    }
  }
}

// Some webhook senders test with GET first; respond OK
export async function GET() {
  return NextResponse.json({ ok: true, provider: "utel" })
}
