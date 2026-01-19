import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/server/db"
import { Provider } from "@prisma/client"
import { processFacebookWebhook } from "@/lib/server/meta-client"

export async function GET(req: NextRequest) {
  const searchParams = req.nextUrl.searchParams
  const mode = searchParams.get("hub.mode")
  const token = searchParams.get("hub.verify_token")
  const challenge = searchParams.get("hub.challenge")

  const verifyToken = process.env.FACEBOOK_VERIFY_TOKEN

  if (mode === "subscribe" && token === verifyToken) {
    console.log("[facebook webhook] verified")
    return new NextResponse(challenge, { status: 200 })
  }

  return NextResponse.json({ error: "Forbidden" }, { status: 403 })
}

import { verifyMetaSignature } from "@/lib/server/webhook-verification"

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text()
    const signature = req.headers.get("x-hub-signature-256") || ""
    const appSecret = process.env.FACEBOOK_APP_SECRET

    if (appSecret && !verifyMetaSignature(rawBody, signature, appSecret)) {
      console.warn("[facebook webhook] invalid signature")
      return NextResponse.json({ error: "Invalid signature" }, { status: 401 })
    }

    const body = JSON.parse(rawBody)

    console.log("[facebook webhook] received:", JSON.stringify(body, null, 2))

    if (body.object !== "page") {
      return NextResponse.json({ status: "ignored" }, { status: 200 })
    }

    const entries = body.entry || []

    for (const entry of entries) {
      const pageId = entry.id

      const channelAccount = await prisma.channelAccount.findFirst({
        where: {
          provider: Provider.facebook,
          externalId: pageId,
          status: "connected",
        },
      })

      if (!channelAccount) {
        console.log("[facebook webhook] no channel account for page:", pageId)
        continue
      }

      await processFacebookWebhook(channelAccount.workspaceId, channelAccount.id, entry)
    }

    return NextResponse.json({ status: "ok" }, { status: 200 })
  } catch (error) {
    console.error("[facebook webhook] error:", error)
    return NextResponse.json({ status: "error" }, { status: 200 })
  }
}
