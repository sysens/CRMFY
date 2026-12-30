import { NextRequest, NextResponse } from "next/server"

import { prisma } from "@/lib/server/db"
import { isAllowedLoadTestWorkspace, isAuthorizedLoadTestRequest } from "@/lib/server/load-test-auth"
import { logger } from "@/lib/server/logger"
import { protectWebhookRequest, readWebhookBodyWithLimit } from "@/lib/server/webhook-security"
import {
  resolveZernioMessageWebhookChannelAccounts,
  verifyZernioWebhookSignature,
  ZERNIO_WEBHOOK_MESSAGE_CHANGE_EVENTS,
  ZERNIO_WEBHOOK_MESSAGE_EVENTS,
  zernioWebhookConversationIds,
  type ZernioWebhookChannelAccountMatch,
} from "@/lib/server/zernio-webhook"
import { refreshZernioConversationMessages, syncConnectedZernioInboxes } from "@/lib/server/zernio-inbox-sync"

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
  // Akkaunt identifikatori faqat imzo tekshirilgan body ichida — shuning uchun
  // rate-limit bu yerda IP bo'yicha qoladi.
  if (gated) return gated

  const bodyResult = await readWebhookBodyWithLimit(request, MAX_BODY_BYTES)
  if (!bodyResult.ok) return bodyResult.response
  const rawBody = bodyResult.text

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

  const changesStoredMessage = ZERNIO_WEBHOOK_MESSAGE_CHANGE_EVENTS.has(event)
  if (!changesStoredMessage && !ZERNIO_WEBHOOK_MESSAGE_EVENTS.has(event)) {
    return NextResponse.json({ ok: true, skipped: event || true })
  }

  const resolved = await resolveZernioMessageWebhookChannelAccounts(parsed)
  if (resolved.length === 0) {
    logger.warn({ event }, "[zernio] webhook: channel account not resolved")
    return NextResponse.json({ ok: true, ignored: true })
  }

  const isLoadTest = isAuthorizedLoadTestRequest(request.headers)
  const matchedAccounts = isLoadTest
    ? resolved.filter((match) => isAllowedLoadTestWorkspace(match.workspaceId, request.headers))
    : resolved
  if (matchedAccounts.length === 0) {
    logger.warn(
      { event, workspaceIds: resolved.map((match) => match.workspaceId) },
      "[zernio] webhook: load-test workspace is not allowed"
    )
    return NextResponse.json({ ok: true, ignored: true })
  }

  // Bir xil Zernio akkaunt bir nechta workspace'da ulangan bo'lishi mumkin —
  // har biriga alohida (o'z API kaliti bilan) sync yetkaziladi.
  let triggered = 0
  for (const matched of matchedAccounts) {
    if (eventId && (await isDuplicateZernioWebhookEvent(matched, eventId, event, runId))) {
      continue
    }
    if (changesStoredMessage) {
      triggerZernioMessageRefresh(matched, event, zernioWebhookConversationIds(parsed))
    } else {
      triggerZernioInboxSync(matched, event)
    }
    triggered += 1
  }

  if (triggered === 0) {
    return NextResponse.json({ ok: true, deduped: true })
  }

  return NextResponse.json({ ok: true })
}

async function isDuplicateZernioWebhookEvent(
  matched: ZernioWebhookChannelAccountMatch,
  eventId: string,
  event: string,
  runId: string | null,
): Promise<boolean> {
  const externalEventId = eventId.length > 2048 ? `${eventId.slice(0, 2045)}…` : eventId

  // WebhookLog'da unique indeks yo'q (boshqa kanallar bitta hodisaga bir nechta yozuv qoldiradi), shuning
  // uchun takror o'qib aniqlanadi. Zernio qayta yuborishda hodisa ID'sini o'zgartirmaydi.
  // shortcut: bir vaqtda kelgan ikki nusxa o'tib ketishi mumkin, lekin sync akkaunt bo'yicha lock ostida va takrorga chidamli
  const existing = await prisma.webhookLog.findFirst({
    where: {
      workspaceId: matched.workspaceId,
      provider: matched.provider,
      externalEventId,
      metadata: { path: ["channelAccountId"], equals: matched.id },
    },
    select: { id: true },
  })
  if (existing) return true

  await prisma.webhookLog.create({
    data: {
      workspaceId: matched.workspaceId,
      provider: matched.provider,
      externalEventId,
      status: "received",
      metadata: {
        provider: "zernio_inbox_webhook",
        event,
        channelAccountId: matched.id,
        ...(runId ? { runId } : {}),
      },
    },
  })
  return false
}

function triggerZernioMessageRefresh(
  matched: ZernioWebhookChannelAccountMatch,
  event: string,
  externalChatIds: string[],
): void {
  void refreshZernioConversationMessages({
    workspaceId: matched.workspaceId,
    channelAccountId: matched.id,
    externalChatIds,
  }).catch((err: unknown) => {
    logger.warn(
      { err, channelAccountId: matched.id, event },
      "[zernio] webhook: message refresh failed",
    )
  })
}

function triggerZernioInboxSync(matched: ZernioWebhookChannelAccountMatch, event: string): void {
  // Sync per-account lock bilan himoyalangan: shu akkaunt uchun boshqa sync
  // ketayotgan bo'lsa, bu chaqiruv "dirty" belgisini qo'yib chiqadi va lock
  // egasi sync'ni yana bir marta takrorlaydi.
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
}
