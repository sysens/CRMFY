import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/server/db"
import { processTikTokWebhook } from "@/lib/server/tiktok-client"
import { logger } from "@/lib/server/logger"

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  // TikTok webhook verification odatda query param orqali bo'ladi
  // Masalan: verify_token yoki challenge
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

import { verifyTikTokSignature } from "@/lib/server/webhook-verification"

export async function POST(req: NextRequest) {
  try {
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
    logger.info(
      { event: payload.event, eventType: payload.event_type },
      "[tiktok webhook] payload parsed"
    )

    // 1. Handle TikTok verification events before signature check
    const eventName =
      (typeof payload.event === "string" ? payload.event : "") ||
      (typeof payload.event_type === "string" ? payload.event_type : "")
    const eventNameLower = eventName.toLowerCase()
    const data =
      payload.data && typeof payload.data === "object"
        ? (payload.data as Record<string, unknown>)
        : null
    const challenge =
      (typeof payload.challenge === "string" ? payload.challenge : null) ||
      (typeof data?.challenge === "string" ? data.challenge : null)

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

    const clientSecret = process.env.TIKTOK_CLIENT_SECRET

    if (!clientSecret) {
      logger.error("[tiktok webhook] TIKTOK_CLIENT_SECRET is not configured")
      return NextResponse.json({ error: "Webhook not configured" }, { status: 503 })
    }

    if (!verifyTikTokSignature(rawBody, signature, clientSecret)) {
      logger.warn(
        { hasSignature: Boolean(signature) },
        "[tiktok webhook] invalid signature"
      )
      return NextResponse.json({ error: "Invalid signature" }, { status: 401 })
    }

    // 2. Extract sender/recipient ids (incoming and outgoing both supported)
    const senderOpenId =
      (typeof data?.sender_open_id === "string" ? data.sender_open_id : null) ||
      (typeof payload.sender_open_id === "string" ? payload.sender_open_id : null) ||
      (typeof payload.user_openid === "string" ? payload.user_openid : null) ||
      (typeof payload.open_id === "string" ? payload.open_id : null)

    const recipientOpenId =
      (typeof data?.recipient_open_id === "string" ? data.recipient_open_id : null) ||
      (typeof payload.recipient_open_id === "string" ? payload.recipient_open_id : null) ||
      (typeof data?.open_id === "string" ? data.open_id : null)

    const candidateIds = Array.from(
      new Set([senderOpenId, recipientOpenId].filter((id): id is string => typeof id === "string" && id.length > 0))
    )

    if (candidateIds.length === 0) {
      logger.warn("[tiktok webhook] No openId candidates found in payload")
      return NextResponse.json({ error: "No openId found" }, { status: 400 })
    }

    const channelAccount = await prisma.channelAccount.findFirst({
      where: {
        provider: "tiktok",
        OR: candidateIds.map((id) => ({ externalId: id })),
      },
    })

    if (!channelAccount) {
      logger.warn({ candidateIds }, "[tiktok webhook] ChannelAccount not found for openId candidates")
      return NextResponse.json({ error: "Channel not found" }, { status: 404 })
    }

    // 3. Webhookni qayta ishlash
    await processTikTokWebhook(
      channelAccount.workspaceId,
      channelAccount.id,
      payload,
      channelAccount.externalId || undefined
    )

    return NextResponse.json({ ok: true })
  } catch (error) {
    logger.error({ err: error }, "[tiktok webhook error]")
    return NextResponse.json({ error: "Internal Error" }, { status: 500 })
  }
}
