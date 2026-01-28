import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/server/db"
import { Provider } from "@prisma/client"
import { exchangeTikTokCodeForToken } from "@/lib/server/tiktok-client"
import crypto from "crypto"
import { encryptSecret } from "@/lib/server/crypto"
import { logger } from "@/lib/server/logger"

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const code = searchParams.get("code")
  const stateB64 = searchParams.get("state")

  // PKCE: code_verifier ni cookie dan olish
  const codeVerifier = req.cookies.get("tiktok_code_verifier")?.value

  if (!code || !stateB64) {
    return NextResponse.json({ error: "Kod yoki state topilmadi" }, { status: 400 })
  }

  if (!codeVerifier) {
    return NextResponse.json({ error: "Code verifier topilmadi" }, { status: 400 })
  }

    try {
      const stateSecret = process.env.TIKTOK_STATE_SECRET || process.env.SESSION_SECRET
      if (!stateSecret) {
        throw new Error("State secret not configured")
      }

      const stateJson = Buffer.from(stateB64, "base64").toString("utf8")
      const decoded = JSON.parse(stateJson) as { payload?: { workspaceId: string; userId: string; ts?: number }, sig?: string }

      if (!decoded.payload || !decoded.sig) {
        return NextResponse.json({ error: "State format invalid" }, { status: 400 })
      }

      const payloadJson = JSON.stringify(decoded.payload)
      const expectedSig = crypto.createHmac("sha256", stateSecret).update(payloadJson).digest("hex")
      if (expectedSig.length !== decoded.sig.length) {
        return NextResponse.json({ error: "State signature invalid" }, { status: 400 })
      }
      if (!crypto.timingSafeEqual(Buffer.from(expectedSig), Buffer.from(decoded.sig))) {
        return NextResponse.json({ error: "State signature invalid" }, { status: 400 })
      }

      const { workspaceId, userId } = decoded.payload

      const clientKey = process.env.TIKTOK_CLIENT_KEY
      const clientSecret = process.env.TIKTOK_CLIENT_SECRET

      if (!clientKey || !clientSecret) {
        throw new Error("TikTok Client Key yoki Secret topilmadi")
      }

      const protocol = req.headers.get("x-forwarded-proto") || "http"
      const host = req.headers.get("host")
      const redirectUri = `${protocol}://${host}/api/integrations/tiktok/callback`

    // 1. Exchange code for token (PKCE bilan)
    const tokenData = await exchangeTikTokCodeForToken(code, clientKey, clientSecret, redirectUri, codeVerifier)
    const { access_token } = tokenData
    
    logger.debug({ openId: tokenData.open_id }, "[tiktok callback] Token exchange ok")

    // 2. Get user info (Login Kit v2) - xatolik bo'lsa ham davom etamiz
    const { getTikTokUserInfo } = await import("@/lib/server/tiktok-client")
    let displayName = "TikTok Account"
    let openId = tokenData.open_id || "" // Token javobidan open_id olish
    
    try {
      const userInfo = await getTikTokUserInfo(access_token)
      displayName = userInfo.display_name || "TikTok Account"
      // Agar tokendan open_id kelmagan bo'lsa, userInfodan olish
      if (!openId && userInfo.open_id) {
        openId = userInfo.open_id
      }
    } catch (userInfoError) {
      logger.warn({ err: userInfoError }, "[tiktok callback] User info olishda xatolik, davom etamiz")
    }

    // open_id majburiy
    if (!openId) {
      throw new Error("TikTok open_id olinmadi")
    }

    // 3. Save to ChannelAccount (findFirst + upsert by id)
    const existingAccount = await prisma.channelAccount.findFirst({
      where: {
        provider: Provider.tiktok,
        externalId: openId,
      },
    })

    if (existingAccount) {
      await prisma.channelAccount.update({
        where: { id: existingAccount.id },
        data: {
          accessTokenEncrypted: encryptSecret(access_token),
          status: "active",
          name: displayName,
          workspaceId,
          userId,
        },
      })
    } else {
      await prisma.channelAccount.create({
        data: {
          workspaceId,
          userId,
          provider: Provider.tiktok,
          externalId: openId,
          name: displayName,
          accessTokenEncrypted: encryptSecret(access_token),
          status: "active",
        },
      })
    }

    // 4. Redirect back to settings (cookie ni o'chirish bilan)
    const response = NextResponse.redirect(`${protocol}://${host}/settings?tab=integrations&tiktok=success`)
    response.cookies.delete("tiktok_code_verifier")
    return response
  } catch (error) {
    logger.error({ err: error }, "[tiktok callback error]")
    const protocol = req.headers.get("x-forwarded-proto") || "http"
    const host = req.headers.get("host")
    const message = error instanceof Error ? error.message : "Xatolik yuz berdi"
    const response = NextResponse.redirect(`${protocol}://${host}/settings?tab=integrations&tiktok=error&message=${encodeURIComponent(message)}`)
    response.cookies.delete("tiktok_code_verifier")
    return response
  }
}
