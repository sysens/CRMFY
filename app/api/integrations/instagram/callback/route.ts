import { NextRequest, NextResponse } from "next/server"

export async function GET(req: NextRequest) {
  const searchParams = req.nextUrl.searchParams
  const code = searchParams.get("code")
  const state = searchParams.get("state")
  const error = searchParams.get("error")
  const errorDescription = searchParams.get("error_description")

  if (error) {
    const redirectUrl = new URL("/settings", req.nextUrl.origin)
    redirectUrl.searchParams.set("tab", "integrations")
    redirectUrl.searchParams.set("instagram_error", errorDescription || error)
    return NextResponse.redirect(redirectUrl)
  }

  if (!code || !state) {
    const redirectUrl = new URL("/settings", req.nextUrl.origin)
    redirectUrl.searchParams.set("tab", "integrations")
    redirectUrl.searchParams.set("instagram_error", "Missing code or state")
    return NextResponse.redirect(redirectUrl)
  }

  const redirectUrl = new URL("/settings", req.nextUrl.origin)
  redirectUrl.searchParams.set("tab", "integrations")
  redirectUrl.searchParams.set("instagram_code", code)
  redirectUrl.searchParams.set("instagram_state", state)
  
  return NextResponse.redirect(redirectUrl)
}
