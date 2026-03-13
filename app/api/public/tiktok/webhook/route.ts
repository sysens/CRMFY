import crypto from "crypto"

import { PrismaClientKnownRequestError } from "@prisma/client/runtime/library"
import { NextRequest, NextResponse } from "next/server"

import { prisma } from "@/lib/server/db"
import { logger } from "@/lib/server/logger"
import { processTikTokWebhook } from "@/lib/server/tiktok-client"
import { verifyTikTokSignature } from "@/lib/server/webhook-verification"
import { resolveConnectedAccountResolution } from "@/lib/server/channel-account-resolution"
import { protectWebhookRequest } from "@/lib/server/webhook-security"
import { Provider } from "@/lib/shared/prisma-enums"

function isDuplicateError(error: unknown) {
  return error instanceof PrismaClientKnownRequestError && error.code === "P2002"
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function pickString(source: Record<string, unknown> | null, ...keys: string[]): string | null {
  if (!source) return null
  for (const key of keys) {
    const value = source[key]
    if (typeof value === "string" && value.trim().length > 0) {
      return value.trim()
    }
  }
  return null
}

function buildExternalEventId(payload: Record<string, unknown>, rawBody: string): string {
  const data = asRecord(payload.data)
  const messageId = pickString(payload, "message_id") ?? pickString(data, "message_id")
  if (messageId) {
    return messageId
  }

  const eventName = pickString(payload, "event", "event_type") ?? "event"
  const sender =
    pickString(data, "sender_open_id", "user_openid", "open_id") ??
    pickString(payload, "sender_open_id", "user_openid", "open_id")
  const recipient =
    pickString(data, "recipient_open_id", "open_id") ??
    pickString(payload, "recipient_open_id", "open_id")
  const createTime =
    pickString(data, "create_time") ??
    pickString(payload, "create_time") ??
    String(Date.now())

  const composite = [eventName, sender ?? "unknown", recipient ?? "unknown", createTime].join(":")
  const digest = crypto.createHash("sha256").update(rawBody).digest("hex").slice(0, 16)
  return `${composite}:${digest}`
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const challenge = searchParams.get("challenge")
  logger.info(
    { hasChallenge: Boolean(challenge) },
    "[tiktok webhook] GET verification request received"
  )

  if (challenge) {
    return new NextResponse(challenge)
  }

  return NextResponse.json({ ok: true })
}

export async function POST(req: NextRequest) {
  try {
    const protectionResponse = await protectWebhookRequest(req, {
      provider: "tiktok",
      maxBodyBytes: 128 * 1024,
      maxRequests: 120,
      windowSeconds: 60,
    })
    if (protectionResponse) {
      return protectionResponse
    }

    const rawBody = await req.text()
    const signature =
      req.headers.get("tiktok-signature") ||
      req.headers.get("x-tiktok-signature") ||
      ""

    logger.info(
      {
        bodySize: rawBody.length,
        hasSignature: Boolean(signature),
      },
      "[tiktok webhook] POST request received"
    )

    const payload = JSON.parse(rawBody) as Record<string, unknown>
    const data = asRecord(payload.data)
    const eventName =
      pickString(payload, "event", "event_type") ??
      pickString(data, "event", "event_type") ??
      ""
    const eventNameLower = eventName.toLowerCase()
    const challenge =
      pickString(payload, "challenge") ??
      pickString(data, "challenge")

    const clientSecret = process.env.TIKTOK_CLIENT_SECRET
    if (!clientSecret) {
      logger.error("[tiktok webhook] TIKTOK_CLIENT_SECRET is not configured")
      return NextResponse.json({ error: "Webhook not configured" }, { status: 503 })
    }

    const senderForChallenge =
      pickString(data, "sender_open_id", "user_openid", "open_id") ??
      pickString(payload, "sender_open_id", "user_openid", "open_id")
    const recipientForChallenge =
      pickString(data, "recipient_open_id", "open_id") ??
      pickString(payload, "recipient_open_id", "open_id")
    const isPureChallenge = Boolean(challenge) && !senderForChallenge && !recipientForChallenge

    if (!signature && !isPureChallenge) {
      logger.warn("[tiktok webhook] missing signature for non-challenge request")
      return NextResponse.json({ error: "Invalid signature" }, { status: 401 })
    }

    if (signature && !verifyTikTokSignature(rawBody, signature, clientSecret)) {
      logger.warn(
        { hasSignature: Boolean(signature) },
        "[tiktok webhook] invalid signature"
      )
      return NextResponse.json({ error: "Invalid signature" }, { status: 401 })
    }

    if (challenge) {
      return new NextResponse(challenge)
    }

    if (
      eventNameLower === "tiktok.ping" ||
      eventNameLower.includes("ping") ||
      eventNameLower.includes("verify") ||
      eventNameLower.includes("challenge")
    ) {
      return NextResponse.json({ ok: true })
    }

    const senderOpenId =
      pickString(data, "sender_open_id", "user_openid", "open_id") ??
      pickString(payload, "sender_open_id", "user_openid", "open_id")
    const recipientOpenId =
      pickString(data, "recipient_open_id", "open_id") ??
      pickString(payload, "recipient_open_id", "open_id")

    const candidateIds = Array.from(
      new Set(
        [senderOpenId, recipientOpenId].filter(
          (id): id is string => typeof id === "string" && id.length > 0
        )
      )
    )

    if (candidateIds.length === 0) {
      logger.warn("[tiktok webhook] no openId candidates found in payload")
      return NextResponse.json({ error: "No openId found" }, { status: 400 })
    }

    const resolution = await resolveConnectedAccountResolution({
      provider: Provider.tiktok,
      externalIds: candidateIds,
    })
    const channelAccount = resolution.account

    if (!channelAccount) {
      const count = await prisma.channelAccount.count({
        where: {
          provider: Provider.tiktok,
          status: { in: ["connected", "active"] },
          externalId: { in: candidateIds },
        },
      })
      logger.warn(
        {
          candidateIds,
          count,
          matchedWorkspaces: resolution.workspaceCount,
        },
        "[tiktok webhook] no resolvable connected channel account for openId candidates"
      )
      return NextResponse.json({ error: "Channel not found" }, { status: 404 })
    }

    if (resolution.duplicateInWorkspace) {
      logger.warn(
        {
          candidateIds,
          workspaceId: channelAccount.workspaceId,
          duplicateCount: resolution.matchCount,
        },
        "[tiktok webhook] duplicate active channel accounts detected; using newest match"
      )
    }

    const externalEventId = buildExternalEventId(payload, rawBody)

    let idempotencyId: string | null = null
    try {
      const idempotent = await prisma.webhookIdempotency.create({
        data: {
          workspaceId: channelAccount.workspaceId,
          provider: Provider.tiktok,
          externalEventId,
        },
        select: { id: true },
      })
      idempotencyId = idempotent.id
    } catch (error) {
      if (isDuplicateError(error)) {
        logger.info({ externalEventId }, "[tiktok webhook] duplicate event ignored")
        return NextResponse.json({ ok: true, deduped: true })
      }
      throw error
    }

    try {
      await processTikTokWebhook(
        channelAccount.workspaceId,
        channelAccount.id,
        payload,
        channelAccount.externalId || undefined
      )
    } catch (error) {
      if (idempotencyId) {
        await prisma.webhookIdempotency.delete({ where: { id: idempotencyId } }).catch(() => {})
      }
      throw error
    }

    return NextResponse.json({ ok: true })
  } catch (error) {
    logger.error({ err: error }, "[tiktok webhook error]")
    return NextResponse.json({ error: "Internal Error" }, { status: 500 })
  }
}
