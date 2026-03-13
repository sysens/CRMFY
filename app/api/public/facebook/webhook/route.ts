import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/server/db"
import { Provider } from "@/lib/shared/prisma-enums"
import { processFacebookWebhook } from "@/lib/server/meta-client"
import { logger } from "@/lib/server/logger"
import { resolveConnectedAccountResolution } from "@/lib/server/channel-account-resolution"
import { protectWebhookRequest } from "@/lib/server/webhook-security"

export async function GET(req: NextRequest) {
  const searchParams = req.nextUrl.searchParams
  const mode = searchParams.get("hub.mode")
  const token = searchParams.get("hub.verify_token")
  const challenge = searchParams.get("hub.challenge")

  const verifyToken = process.env.FACEBOOK_VERIFY_TOKEN

  if (!verifyToken) {
    logger.error("[facebook webhook] FACEBOOK_VERIFY_TOKEN is not configured")
    return NextResponse.json({ error: "Webhook not configured" }, { status: 503 })
  }

  if (mode === "subscribe" && challenge != null && token != null && verifyToken != null && token === verifyToken) {
    logger.info("[facebook webhook] verified")
    return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain" } })
  }

  return NextResponse.json({ error: "Forbidden" }, { status: 403 })
}

import { verifyMetaSignature } from "@/lib/server/webhook-verification"

export async function POST(req: NextRequest) {
  try {
    const protectionResponse = await protectWebhookRequest(req, {
      provider: "facebook",
      maxBodyBytes: 128 * 1024,
      maxRequests: 120,
      windowSeconds: 60,
    })
    if (protectionResponse) {
      return protectionResponse
    }

    const rawBody = await req.text()
    const signature = req.headers.get("x-hub-signature-256") || ""
    const appSecret = process.env.FACEBOOK_APP_SECRET

    if (!appSecret) {
      logger.error("[facebook webhook] FACEBOOK_APP_SECRET is not configured")
      return NextResponse.json({ error: "Webhook not configured" }, { status: 503 })
    }

    if (!verifyMetaSignature(rawBody, signature, appSecret)) {
      logger.warn("[facebook webhook] invalid signature")
      return NextResponse.json({ error: "Invalid signature" }, { status: 401 })
    }

    const body = JSON.parse(rawBody)

    logger.debug({ object: body.object }, "[facebook webhook] received")

    if (body.object !== "page") {
      return NextResponse.json({ status: "ignored" }, { status: 200 })
    }

    const entries = body.entry || []

    for (const entry of entries) {
      const pageId = entry.id
      const resolution = await resolveConnectedAccountResolution({
        provider: Provider.facebook,
        externalIds: [pageId],
      })
      const channelAccount = resolution.account

      if (!channelAccount) {
        const count = await prisma.channelAccount.count({
          where: {
            provider: Provider.facebook,
            status: { in: ["connected", "active"] },
            externalId: pageId,
          },
        })
        logger.warn(
          {
            pageId,
            count,
            matchedWorkspaces: resolution.workspaceCount,
          },
          "[facebook webhook] no resolvable connected channel account for page"
        )
        continue
      }

      if (resolution.duplicateInWorkspace) {
        logger.warn(
          {
            pageId,
            workspaceId: channelAccount.workspaceId,
            duplicateCount: resolution.matchCount,
          },
          "[facebook webhook] duplicate active channel accounts detected; using newest match"
        )
      }

      try {
        await processFacebookWebhook(channelAccount.workspaceId, channelAccount.id, entry)
      } catch (error) {
        logger.error(
          { err: error, workspaceId: channelAccount.workspaceId, pageId },
          "[facebook webhook] failed to process entry"
        )
      }
    }

    return NextResponse.json({ status: "ok" }, { status: 200 })
  } catch (error) {
    logger.error({ err: error }, "[facebook webhook] error")
    return NextResponse.json({ status: "error" }, { status: 200 })
  }
}
