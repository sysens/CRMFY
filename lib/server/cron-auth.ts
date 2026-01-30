import { NextRequest, NextResponse } from "next/server"
import crypto from "crypto"
import { logger } from "./logger"

function timingSafeCompare(a: string, b: string): boolean {
  if (a.length !== b.length) {
    const dummy = Buffer.from(a)
    crypto.timingSafeEqual(dummy, dummy)
    return false
  }
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b))
}

/**
 * Cron endpoint uchun auth: Authorization Bearer, X-Cron-Secret header yoki query ?cron_secret=.
 * Tashqi cron va ichki trigger (inbox POST) ishlashi uchun; proxy Authorization/query ni olib tashlasa X-Cron-Secret ishlatiladi.
 */
export function verifyCronAuth(req: NextRequest | Request): NextResponse | null {
  const cronSecret = process.env.CRON_SECRET

  if (!cronSecret) {
    return NextResponse.json(
      { error: "CRON_SECRET not configured" },
      { status: 500 }
    )
  }

  let token: string | null = null

  const authHeader = req.headers.get("authorization")
  if (authHeader) {
    const parts = authHeader.split(" ")
    if (parts.length === 2 && parts[0] === "Bearer" && parts[1]) {
      token = parts[1]
    }
  }

  if (!token) {
    const xCronSecret = req.headers.get("x-cron-secret")
    if (xCronSecret) token = xCronSecret
  }

  if (!token) {
    try {
      const url = new URL(req.url)
      const querySecret = url.searchParams.get("cron_secret")
      if (querySecret) token = querySecret
    } catch (err) {
      logger.debug(
        { err: err instanceof Error ? err.message : err },
        "[cron-auth] req.url parse failed, cron_secret query not available"
      )
    }
  }

  if (!token) {
    logger.warn(
      "[cron-auth] Unauthorized: no token (Authorization Bearer, X-Cron-Secret or cron_secret query). Check proxy/edge does not strip headers or query."
    )
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401 }
    )
  }

  if (!timingSafeCompare(token, cronSecret)) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401 }
    )
  }

  return null
}
