import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import {
  processSipWebhookEvent,
  verifySipWebhookSecret,
} from "@/lib/server/telephony/sip.service"
import { protectWebhookRequest, readWebhookBodyWithLimit } from "@/lib/server/webhook-security"

const SIP_WEBHOOK_MAX_BODY_BYTES = 32 * 1024

const webhookSchema = z.object({
  accountId: z.string().min(1).max(100),
  eventId: z.string().min(1).max(200),
  type: z.enum(["call.inbound", "call.outbound", "call.missed", "call.answered", "call.completed"]),
  // call.answered/call.completed yo'nalishni bildirmaydi; berilmasa kiruvchi deb olinadi
  direction: z.enum(["in", "out"]).optional(),
  externalCallId: z.string().min(1).max(200),
  phoneNumber: z.string().min(1).max(64),
  dealId: z.string().min(1).max(100).optional(),
  conversationId: z.string().min(1).optional(),
  durationSeconds: z.number().int().nonnegative().optional(),
  // ATS vaqtni soniyasiz ham yuborishi mumkin (zod 4 da .datetime() buni rad etadi)
  occurredAt: z.string().datetime().or(z.string().datetime({ precision: -1 })).optional(),
  // Yaroqsiz havola qo'ng'iroqning o'zini yo'qotmasin: u shunchaki tashlab yuboriladi.
  recordingUrl: z.string().url().max(2048).optional().catch(undefined),
})

function getBearerSecret(req: NextRequest): string | null {
  const authorization = req.headers.get("authorization")
  if (authorization?.toLowerCase().startsWith("bearer ")) {
    return authorization.slice(7).trim()
  }
  return req.headers.get("x-crmfy-telephony-secret")
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return {}
  }
}

export async function POST(req: NextRequest) {
  const body = await readWebhookBodyWithLimit(req, SIP_WEBHOOK_MAX_BODY_BYTES)
  if (!body.ok) return body.response

  const parsed = webhookSchema.safeParse(parseJson(body.text))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  // Tenant-scoped rate limit (per SIP account) instead of a shared IP bucket
  const protectionResponse = await protectWebhookRequest(req, {
    provider: "sip",
    maxBodyBytes: SIP_WEBHOOK_MAX_BODY_BYTES,
    maxRequests: 300,
    windowSeconds: 60,
    rateLimitKey: parsed.data.accountId,
  })
  if (protectionResponse) return protectionResponse

  const verification = await verifySipWebhookSecret({
    accountId: parsed.data.accountId,
    providedSecret: getBearerSecret(req),
  })
  if (!verification.valid) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const result = await processSipWebhookEvent({
    account: verification.account,
    payload: parsed.data,
  })

  return NextResponse.json({ success: true, ...result })
}
