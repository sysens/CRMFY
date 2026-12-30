import { NextRequest, NextResponse } from "next/server"
import { getAuth, shouldUseSecureCookies } from "@/lib/server/auth"
import { getAppUrlBase } from "@/lib/server/app-url"
import {
  buildTikTokBusinessOAuthUrl,
  getTikTokRedirectUri,
  TIKTOK_OAUTH_COOKIE,
  TIKTOK_OAUTH_TTL_SECONDS,
} from "@/lib/server/tiktok-client"
import crypto from "crypto"
import { logger } from "@/lib/server/logger"
import { hasIntegrationSettingsAccessForAuth } from "@/lib/server/permissions"

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!auth.membership || !(await hasIntegrationSettingsAccessForAuth(auth, "edit"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const { session } = auth

  const businessAppId = process.env.TIKTOK_BUSINESS_APP_ID
  if (!businessAppId || !process.env.TIKTOK_BUSINESS_APP_SECRET) {
    return NextResponse.json({ error: "TikTok Business App ID yoki Secret topilmadi" }, { status: 500 })
  }

  const appUrl = getAppUrlBase(process.env.NODE_ENV === "development" ? "http://localhost:3000" : "")
  if (!appUrl) {
    return NextResponse.json({ error: "APP_URL not configured" }, { status: 500 })
  }

  const stateSecret = process.env.TIKTOK_STATE_SECRET || process.env.SESSION_SECRET
  if (!stateSecret) {
    logger.error("TIKTOK_STATE_SECRET or SESSION_SECRET not configured")
    return NextResponse.json({ error: "State secret not configured" }, { status: 500 })
  }

  const payload = {
    workspaceId: session.workspaceId,
    userId: session.userId,
    ts: Date.now(),
  }
  const payloadJson = JSON.stringify(payload)
  const sig = crypto.createHmac("sha256", stateSecret).update(payloadJson).digest("hex")
  const state = Buffer.from(JSON.stringify({ payload, sig })).toString("base64")

  const response = NextResponse.redirect(
    buildTikTokBusinessOAuthUrl(businessAppId, getTikTokRedirectUri(appUrl), state)
  )
  response.cookies.set({
    ...TIKTOK_OAUTH_COOKIE,
    value: sig,
    httpOnly: true,
    secure: shouldUseSecureCookies(req),
    // "strict" bo'lsa, brauzer TikTok'dan qaytganda cookie'ni yubormaydi.
    sameSite: "lax",
    maxAge: TIKTOK_OAUTH_TTL_SECONDS,
  })
  return response
}
