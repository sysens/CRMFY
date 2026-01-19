import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/server/db"
import { processTikTokWebhook } from "@/lib/server/tiktok-client"

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  // TikTok webhook verification odatda query param orqali bo'ladi
  // Masalan: verify_token yoki challenge
  const challenge = searchParams.get("challenge")
  
  if (challenge) {
    return new NextResponse(challenge)
  }

  return NextResponse.json({ ok: true })
}

import { verifyTikTokSignature } from "@/lib/server/webhook-verification"

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text()
    const signature = req.headers.get("x-tiktok-signature") || ""
    const clientSecret = process.env.TIKTOK_CLIENT_SECRET

    if (clientSecret && !verifyTikTokSignature(rawBody, signature, clientSecret)) {
      console.warn("[tiktok webhook] invalid signature")
      return NextResponse.json({ error: "Invalid signature" }, { status: 401 })
    }

    const payload = JSON.parse(rawBody)
    console.log("[tiktok webhook payload]", JSON.stringify(payload, null, 2))

    // 1. Handle TikTok ping event (verification)
    if (payload.event === "tiktok.ping") {
      return NextResponse.json({ ok: true })
    }

    // 2. Extract openId based on different possible structures
    const openId = 
      payload.data?.recipient_open_id || 
      payload.data?.sender_open_id || 
      payload.user_openid ||
      payload.open_id

    if (!openId) {
      console.warn("[tiktok webhook] No openId found in payload")
      return NextResponse.json({ error: "No openId found" }, { status: 400 })
    }

    const channelAccount = await prisma.channelAccount.findFirst({
      where: {
        provider: "tiktok",
        externalId: openId,
      },
    })

    if (!channelAccount) {
      console.warn("[tiktok webhook] ChannelAccount not found for openId:", openId)
      return NextResponse.json({ error: "Channel not found" }, { status: 404 })
    }

    // 2. Webhookni qayta ishlash
    await processTikTokWebhook(channelAccount.workspaceId, channelAccount.id, payload)

    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error("[tiktok webhook error]", error)
    return NextResponse.json({ error: "Internal Error" }, { status: 500 })
  }
}
