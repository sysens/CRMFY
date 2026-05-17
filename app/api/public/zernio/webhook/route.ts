import { PrismaClientKnownRequestError } from "@prisma/client/runtime/library"
import { NextRequest, NextResponse } from "next/server"

import { prisma } from "@/lib/server/db"
import { isAllowedLoadTestWorkspace, isAuthorizedLoadTestRequest } from "@/lib/server/load-test-auth"
import { logger } from "@/lib/server/logger"
import { protectWebhookRequest } from "@/lib/server/webhook-security"
import {
  resolveZernioMessageWebhookChannelAccount,
  verifyZernioWebhookSignature,
  ZERNIO_WEBHOOK_MESSAGE_EVENTS,
} from "@/lib/server/zernio-webhook"
import { syncConnectedZernioInboxes } from "@/lib/server/zernio-inbox-sync"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

const MAX_BODY_BYTES = 512 * 1024

function optionalStringField(payload: Record<string, unknown>, key: string): string | null {
  const value = payload[key]
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null
}

export async function POST(request: NextRequest) {
  const gated = await protectWebhookRequest(request, {
    provider: "zernio",
    maxBodyBytes: MAX_BODY_BYTES,
    maxRequests: 300,
    windowSeconds: 60,
  })
  if (gated) return gated

  const rawBody = await request.text()

  const secretEnv = process.env.ZERNIO_WEBHOOK_SECRET
  if (!secretEnv) {
    logger.error("[zernio] webhook: ZERNIO_WEBHOOK_SECRET is not set — refusing delivery")
    return NextResponse.json({ error: "Webhook misconfigured" }, { status: 503 })
  }

  const sig =
    request.headers.get("x-zernio-signature") ?? request.headers.get("X-Zernio-Signature")
  const legacy =
    request.headers.get("x-late-signature") ?? request.headers.get("X-Late-Signature")

  if (
    !verifyZernioWebhookSignature({
      secret: secretEnv,
      rawBody,
      signature: sig,
      legacySignature: legacy,
    })
  ) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 })
  }

  let parsed: Record<string, unknown>
  try {
    parsed = JSON.parse(rawBody) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
  }

  const event = typeof parsed.event === "string" ? parsed.event : ""
  const runId = optionalStringField(parsed, "runId") ?? optionalStringField(parsed, "k6RunId")
  const eventIdHeader =
    request.headers.get("x-zernio-event-id") ?? request.headers.get("X-Zernio-Event-Id")
  const idFromPayload =
    typeof parsed.id === "string" && parsed.id.trim().length > 0 ? parsed.id.trim() : null
  const headerTrimmed = eventIdHeader?.trim()
  const eventId =
    idFromPayload ?? (headerTrimmed && headerTrimmed.length > 0 ? headerTrimmed : null)

  if (!ZERNIO_WEBHOOK_MESSAGE_EVENTS.has(event)) {
    return NextResponse.json({ ok: true, skipped: event || true })
  }

  const matched = await resolveZernioMessageWebhookChannelAccount(parsed)
  if (!matched) {
    logger.warn({ event }, "[zernio] webhook: channel account not resolved")
    return NextResponse.json({ ok: true, ignored: true })
  }

  if (isAuthorizedLoadTestRequest(request.headers) && !isAllowedLoadTestWorkspace(matched.workspaceId, request.headers)) {
    logger.warn(
      { event, workspaceId: matched.workspaceId },
      "[zernio] webhook: load-test workspace is not allowed"
    )
    return NextResponse.json({ ok: true, ignored: true })
  }

  if (eventId) {
    try {
      await prisma.webhookLog.create({
        data: {
          workspaceId: matched.workspaceId,
          provider: matched.provider,
          externalEventId:
            eventId.length > 2048 ? `${eventId.slice(0, 2045)}…` : eventId,
          status: "received",
          metadata: {
            provider: "zernio_inbox_webhook",
            event,
            ...(runId ? { runId } : {}),
          },
        },
      })
    } catch (error) {
      if (
        error instanceof PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        return NextResponse.json({ ok: true, deduped: true })
      }
      throw error
    }
  }

  void syncConnectedZernioInboxes({
    channelAccountId: matched.id,
    workspaceId: matched.workspaceId,
    conversationLimit: 25,
    messageLimit: 80,
    limitAccounts: 1,
  }).catch((err: unknown) => {
    logger.warn(
      { err, channelAccountId: matched.id, event },
      "[zernio] webhook: inbox sync failed",
    )
  })

  return NextResponse.json({ ok: true })
}
