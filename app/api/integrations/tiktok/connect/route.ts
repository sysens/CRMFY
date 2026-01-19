import { NextRequest, NextResponse } from "next/server"
import { getAuth } from "@/lib/server/auth"
import { buildTikTokOAuthUrl } from "@/lib/server/tiktok-client"

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { session } = auth

  const clientKey = process.env.TIKTOK_CLIENT_KEY
  if (!clientKey) {
    return NextResponse.json({ error: "TikTok Client Key topilmadi" }, { status: 500 })
  }

  const protocol = req.headers.get("x-forwarded-proto") || "http"
  const host = req.headers.get("host")
  const redirectUri = `${protocol}://${host}/api/integrations/tiktok/callback`
  
  const state = JSON.stringify({
    workspaceId: session.workspaceId,
    userId: session.userId,
  })

  const { url: authUrl, codeVerifier } = await buildTikTokOAuthUrl(clientKey, redirectUri, btoa(state))

  const response = NextResponse.redirect(authUrl)
  
  // code_verifier ni cookie da saqlash (callback da kerak bo'ladi)
  response.cookies.set("tiktok_code_verifier", codeVerifier, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 600, // 10 daqiqa
    path: "/",
  })

  return response
}
