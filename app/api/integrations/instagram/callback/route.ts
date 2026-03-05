import { NextRequest, NextResponse } from "next/server"

export async function GET(req: NextRequest) {
  const searchParams = req.nextUrl.searchParams
  const code = searchParams.get("code")
  const state = searchParams.get("state")
  const error = searchParams.get("error")
  const errorDescription = searchParams.get("error_description")
  const redirectUrl = new URL("/settings", req.nextUrl.origin)
  redirectUrl.searchParams.set("tab", "integrations")
  const fragment = new URLSearchParams()

  if (error) {
    fragment.set("instagram_error", errorDescription || error)
    redirectUrl.hash = fragment.toString()
    return NextResponse.redirect(redirectUrl)
  }

  if (!code || !state) {
    fragment.set("instagram_error", "Missing code or state")
    redirectUrl.hash = fragment.toString()
    return NextResponse.redirect(redirectUrl)
  }

  fragment.set("instagram_code", code)
  fragment.set("instagram_state", state)
  redirectUrl.hash = fragment.toString()

  return NextResponse.redirect(redirectUrl)
}
