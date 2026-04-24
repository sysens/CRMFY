import { NextRequest, NextResponse } from "next/server"
import { getAuth, shouldUseSecureCookies } from "@/lib/server/auth"
import { getAppUrlBase } from "@/lib/server/app-url"
import { buildTikTokOAuthUrl } from "@/lib/server/tiktok-client"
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

  const clientKey = process.env.TIKTOK_CLIENT_KEY
  if (!clientKey) {
    return NextResponse.json({ error: "TikTok Client Key topilmadi" }, { status: 500 })
  }

  const appUrl = getAppUrlBase(process.env.NODE_ENV === "development" ? "http://localhost:3000" : "")
  if (!appUrl) {
    return NextResponse.json({ error: "APP_URL not configured" }, { status: 500 })
  }
  const redirectUri = `${appUrl}/api/integrations/tiktok/callback`
  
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

  const { url: authUrl, codeVerifier } = await buildTikTokOAuthUrl(clientKey, redirectUri, state)

  const response = NextResponse.redirect(authUrl)
  
  // code_verifier ni cookie da saqlash (callback da kerak bo'ladi)
  response.cookies.set("tiktok_code_verifier", codeVerifier, {
    httpOnly: true,
    secure: shouldUseSecureCookies(req),
    sameSite: "lax",
    maxAge: 600, // 10 daqiqa
    path: "/",
  })

  return response
}
