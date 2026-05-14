import { NextRequest, NextResponse } from "next/server"

import {
  normalizeSipuniWebhookEvent,
  processSipWebhookEvent,
  verifySipWebhookSecret,
} from "@/lib/server/telephony/sip.service"

function getBearerSecret(req: NextRequest, url: URL): string | null {
  const authorization = req.headers.get("authorization")
  if (authorization?.toLowerCase().startsWith("bearer ")) {
    return authorization.slice(7).trim()
  }
  const headerSecret = req.headers.get("x-crmfy-telephony-secret")
  if (headerSecret) return headerSecret
  return url.searchParams.get("secret")
}

async function parseSipuniBody(req: NextRequest): Promise<Record<string, unknown>> {
  const contentType = (req.headers.get("content-type") ?? "").toLowerCase()
  if (contentType.includes("application/json")) {
    const json = await req.json().catch(() => null)
    return (json && typeof json === "object" ? (json as Record<string, unknown>) : {})
  }
  const text = await req.text().catch(() => "")
  const params = new URLSearchParams(text)
  const result: Record<string, unknown> = {}
  for (const [key, value] of params.entries()) {
    result[key] = value
  }
  return result
}

export async function POST(req: NextRequest) {
  const url = new URL(req.url)
  const accountId = url.searchParams.get("accountId")
  if (!accountId) {
    return NextResponse.json({ error: "accountId query param required" }, { status: 400 })
  }

  const providedSecret = getBearerSecret(req, url)
  const verification = await verifySipWebhookSecret({ accountId, providedSecret })
  if (!verification.valid) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const rawBody = await parseSipuniBody(req)
  const payload = normalizeSipuniWebhookEvent(rawBody, accountId)
  if (!payload) {
    return NextResponse.json({ error: "Unsupported Sipuni event" }, { status: 400 })
  }

  const result = await processSipWebhookEvent({
    account: verification.account,
    payload,
  })

  return NextResponse.json({ success: true, ...result })
}
