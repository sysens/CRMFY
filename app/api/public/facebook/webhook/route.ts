import { PrismaClientKnownRequestError } from "@prisma/client/runtime/library"
import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/server/db"
import { Provider } from "@/lib/shared/prisma-enums"
import { processFacebookWebhook } from "@/lib/server/meta-client"
import { logger } from "@/lib/server/logger"
import { resolveConnectedAccountResolution } from "@/lib/server/channel-account-resolution"
import { protectWebhookRequest, readWebhookBodyWithLimit } from "@/lib/server/webhook-security"
import { verifyMetaSignature, verifyWebhookVerifyToken } from "@/lib/server/webhook-verification"

const MAX_BODY_BYTES = 128 * 1024

/** `Message (workspaceId, conversationId, externalMessageId)` unique buzilishi. */
function isMessageAlreadyPersistedError(error: unknown): boolean {
  if (!(error instanceof PrismaClientKnownRequestError) || error.code !== "P2002") return false
  const meta = (error.meta ?? {}) as { modelName?: unknown; target?: unknown }
  if (meta.modelName === "Message") return true
  const target = meta.target
  if (Array.isArray(target)) return target.includes("externalMessageId")
  return typeof target === "string" && target.startsWith("Message_")
}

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

  if (mode === "subscribe" && challenge != null && verifyWebhookVerifyToken(token, verifyToken)) {
    logger.info("[facebook webhook] verified")
    return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain" } })
  }

  return NextResponse.json({ error: "Forbidden" }, { status: 403 })
}

export async function POST(req: NextRequest) {
  try {
    // Page id faqat imzo tekshirilgan body ichida — rate-limit IP bo'yicha qoladi.
    const protectionResponse = await protectWebhookRequest(req, {
      provider: "facebook",
      maxBodyBytes: MAX_BODY_BYTES,
      maxRequests: 120,
      windowSeconds: 60,
    })
    if (protectionResponse) {
      return protectionResponse
    }

    const bodyResult = await readWebhookBodyWithLimit(req, MAX_BODY_BYTES)
    if (!bodyResult.ok) {
      return bodyResult.response
    }
    const rawBody = bodyResult.text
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

    let body: { object?: unknown; entry?: unknown }
    try {
      body = JSON.parse(rawBody)
    } catch {
      // Imzo to'g'ri, lekin JSON buzuq — qayta yuborish yordam bermaydi.
      logger.warn("[facebook webhook] invalid JSON payload ignored")
      return NextResponse.json({ status: "ignored" }, { status: 200 })
    }

    logger.debug({ object: body?.object }, "[facebook webhook] received")

    if (body?.object !== "page") {
      return NextResponse.json({ status: "ignored" }, { status: 200 })
    }

    const entries = Array.isArray(body.entry) ? body.entry : []
    let failedEntries = 0

    for (const entry of entries) {
      const pageId = entry?.id
      if (typeof pageId !== "string" || pageId.length === 0) continue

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
        // Xatoda servis idempotency qatorini o'chiradi va xatoni qayta otadi.
        await processFacebookWebhook(channelAccount.workspaceId, channelAccount.id, entry)
      } catch (error) {
        if (isMessageAlreadyPersistedError(error)) {
          // Oldingi urinishda xabar saqlangan, keyingi side-effect yiqilgan —
          // qayta yuborish faqat cheksiz retry loop'ga olib keladi.
          logger.warn(
            { err: error, workspaceId: channelAccount.workspaceId, pageId },
            "[facebook webhook] message already persisted; acknowledging redelivery"
          )
          continue
        }
        failedEntries += 1
        logger.error(
          { err: error, workspaceId: channelAccount.workspaceId, pageId },
          "[facebook webhook] failed to process entry"
        )
      }
    }

    if (failedEntries > 0) {
      // 5xx — Meta yetkazishni qayta yuboradi; muvaffaqiyatli qayta ishlangan
      // xabarlar idempotency qatorlari tufayli dublikat bo'lmaydi.
      return NextResponse.json({ status: "error", failedEntries }, { status: 500 })
    }

    return NextResponse.json({ status: "ok" }, { status: 200 })
  } catch (error) {
    logger.error({ err: error }, "[facebook webhook] error")
    return NextResponse.json({ status: "error" }, { status: 500 })
  }
}
