import { NextRequest, NextResponse } from "next/server"

import { logger } from "@/lib/server/logger"
import {
  normalizeSipuniWebhookEvent,
  processSipWebhookEvent,
  verifySipWebhookSecret,
} from "@/lib/server/telephony/sip.service"
import { protectWebhookRequest, readWebhookBodyWithLimit } from "@/lib/server/webhook-security"

const SIPUNI_WEBHOOK_MAX_BODY_BYTES = 32 * 1024

function getBearerSecret(req: NextRequest, url: URL): string | null {
  const authorization = req.headers.get("authorization")
  if (authorization?.toLowerCase().startsWith("bearer ")) {
    return authorization.slice(7).trim()
  }
  const headerSecret = req.headers.get("x-crmfy-telephony-secret")
  if (headerSecret) return headerSecret
  return url.searchParams.get("secret")
}

function parseSipuniBody(contentTypeHeader: string | null, text: string): Record<string, unknown> {
  const contentType = (contentTypeHeader ?? "").toLowerCase()
  if (contentType.includes("application/json")) {
    try {
      const json: unknown = JSON.parse(text)
      return json && typeof json === "object" && !Array.isArray(json) ? (json as Record<string, unknown>) : {}
    } catch {
      return {}
    }
  }
  const params = new URLSearchParams(text)
  const result: Record<string, unknown> = {}
  for (const [key, value] of params.entries()) {
    result[key] = value
  }
  return result
}

/** Sipuni hodisalarni GET yoki POST bilan yuboradi (GET'da parametrlar URL ichida keladi). */
export async function GET(req: NextRequest) {
  return handleSipuniWebhook(req)
}

export async function POST(req: NextRequest) {
  return handleSipuniWebhook(req)
}

async function handleSipuniWebhook(req: NextRequest) {
  const url = new URL(req.url)
  const accountId = url.searchParams.get("accountId")
  if (!accountId || accountId.length > 100) {
    return NextResponse.json({ error: "accountId query param required" }, { status: 400 })
  }

  // Tenant-scoped rate limit (per SIP account) + body size cap
  const protectionResponse = await protectWebhookRequest(req, {
    provider: "sipuni",
    maxBodyBytes: SIPUNI_WEBHOOK_MAX_BODY_BYTES,
    maxRequests: 300,
    windowSeconds: 60,
    rateLimitKey: accountId,
  })
  if (protectionResponse) return protectionResponse

  const providedSecret = getBearerSecret(req, url)
  const verification = await verifySipWebhookSecret({ accountId, providedSecret })
  if (!verification.valid) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const body = await readWebhookBodyWithLimit(req, SIPUNI_WEBHOOK_MAX_BODY_BYTES)
  if (!body.ok) return body.response
  const rawEvent =
    req.method === "GET"
      ? Object.fromEntries(url.searchParams)
      : parseSipuniBody(req.headers.get("content-type"), body.text)
  const payload = normalizeSipuniWebhookEvent(rawEvent, accountId)
  if (!payload) {
    // {"success": true} qaytmasa Sipuni hodisa yuborishni to'xtatib qo'yishi mumkin (ichki qo'ng'iroq, event=4).
    logger.info({ accountId, fields: Object.keys(rawEvent) }, "[sipuni] event skipped")
    return NextResponse.json({ success: true, skipped: true })
  }

  const result = await processSipWebhookEvent({
    account: verification.account,
    payload,
  })

  return NextResponse.json({ success: true, ...result })
}
