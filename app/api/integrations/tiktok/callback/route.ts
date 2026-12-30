import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/server/db"
import { Provider } from "@/lib/shared/prisma-enums"
import {
  exchangeTikTokAuthCode,
  getTikTokRedirectUri,
  TIKTOK_OAUTH_COOKIE,
  TIKTOK_OAUTH_TTL_SECONDS,
  toTikTokTokenColumns,
} from "@/lib/server/tiktok-client"
import crypto from "crypto"
import { getAppUrlBase } from "@/lib/server/app-url"
import { logger } from "@/lib/server/logger"
import { notifyIntegrationActivity } from "@/lib/server/monitoring/activity-alerts"

const CONNECT_FAILED = "TikTok'ni ulab bo'lmadi. Qaytadan urinib ko'ring"

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const code = searchParams.get("auth_code") || searchParams.get("code")
  const stateB64 = searchParams.get("state")
  const appUrl = getAppUrlBase(process.env.NODE_ENV === "development" ? "http://localhost:3000" : "")
  if (!appUrl) {
    return NextResponse.json({ error: "APP_URL not configured" }, { status: 500 })
  }
  const origin = appUrl

  const redirectToSettings = (result: string) => {
    const response = NextResponse.redirect(`${origin}/settings?tab=integrations&${result}`)
    response.cookies.delete(TIKTOK_OAUTH_COOKIE)
    return response
  }
  const redirectWithError = (message: string) =>
    redirectToSettings(`tiktok=error&message=${encodeURIComponent(message)}`)

  const refuse = (reason: string) => {
    logger.warn({ reason }, "[tiktok callback] refused")
    return redirectWithError(CONNECT_FAILED)
  }

  const oauthError = searchParams.get("error")
  if (oauthError) {
    logger.warn(
      { oauthError: oauthError.slice(0, 200), description: searchParams.get("error_description")?.slice(0, 500) },
      "[tiktok callback] TikTok returned an error"
    )
    return redirectWithError("TikTok'da ruxsat berilmadi. Qaytadan urinib, so'ralgan ruxsatlarni tasdiqlang")
  }

  if (!code || !stateB64) {
    return refuse("code or state is missing")
  }

    try {
      const stateSecret = process.env.TIKTOK_STATE_SECRET || process.env.SESSION_SECRET
      if (!stateSecret) {
        throw new Error("State secret not configured")
      }

      const stateJson = Buffer.from(stateB64, "base64").toString("utf8")
      const decoded = JSON.parse(stateJson) as {
        payload?: { workspaceId: string; userId: string; ts?: number }
        sig?: string
      }

      if (!decoded.payload || !decoded.sig) {
        return refuse("state format is invalid")
      }

      const payloadJson = JSON.stringify(decoded.payload)
      const expectedSig = crypto.createHmac("sha256", stateSecret).update(payloadJson).digest("hex")
      if (expectedSig.length !== decoded.sig.length) {
        return refuse("state signature is invalid")
      }
      if (!crypto.timingSafeEqual(Buffer.from(expectedSig), Buffer.from(decoded.sig))) {
        return refuse("state signature is invalid")
      }

      const { workspaceId, userId, ts = 0 } = decoded.payload

      if (
        req.cookies.get(TIKTOK_OAUTH_COOKIE.name)?.value !== decoded.sig ||
        Date.now() - ts > TIKTOK_OAUTH_TTL_SECONDS * 1000
      ) {
        return redirectWithError("Ulash muddati tugagan yoki u boshqa brauzerda boshlangan. Qaytadan urinib ko'ring")
      }

      const member = await prisma.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId, userId } },
        select: { userId: true },
      })
      if (!member) {
        return redirectWithError("Siz endi bu ish maydoni a'zosi emassiz")
      }

      const token = await exchangeTikTokAuthCode(code, getTikTokRedirectUri(origin))
      // DM API'dagi business_id ham, webhook'dagi user_openid ham shu open_id.
      const businessId = token.open_id

      // Uzilgan qator tarix uchun saqlanadi, shuning uchun u boshqa workspace'ga ulashga to'siq emas.
      const otherWorkspaceAccount = await prisma.channelAccount.findFirst({
        where: {
          provider: Provider.tiktok,
          externalId: businessId,
          workspaceId: { not: workspaceId },
          status: { not: "disconnected" },
        },
        select: { id: true },
      })

      if (otherWorkspaceAccount) {
        return redirectWithError("Bu TikTok Business akkaunt boshqa workspace'ga ulangan")
      }

      const accountData = {
        ...toTikTokTokenColumns(token),
        name: `TikTok Business ${businessId.slice(-6)}`,
        userId,
      }
      const account = await prisma.channelAccount.upsert({
        where: {
          workspaceId_provider_externalId: {
            workspaceId,
            provider: Provider.tiktok,
            externalId: businessId,
          },
        },
        update: { ...accountData, disconnectedAt: null },
        create: {
          ...accountData,
          workspaceId,
          provider: Provider.tiktok,
          externalId: businessId,
        },
      })

      await prisma.channelAccountMember.upsert({
        where: {
          workspaceId_channelAccountId_userId: {
            workspaceId,
            channelAccountId: account.id,
            userId,
          },
        },
        update: {
          linkedByUserId: userId,
        },
        create: {
          workspaceId,
          channelAccountId: account.id,
          userId,
          linkedByUserId: userId,
        },
      })

      void notifyIntegrationActivity({
        event: "connected",
        provider: "tiktok",
        channelAccountId: account.id,
        workspaceId,
        actorUserId: userId,
        status: account.status,
        reason: "tiktok_business_connected",
      }).catch((error: unknown) => {
        logger.warn({ err: error, channelAccountId: account.id }, "[monitoring-bot] failed to report TikTok connect")
      })

      return redirectToSettings("tiktok=success")
  } catch (error) {
    logger.error({ err: error }, "[tiktok callback error]")
    return redirectWithError(CONNECT_FAILED)
  }
}
