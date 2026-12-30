import { NextRequest, NextResponse } from "next/server"
import crypto from "crypto"
import { logger } from "./logger"

function timingSafeCompare(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  if (left.length !== right.length) {
    crypto.timingSafeEqual(left, left)
    return false
  }
  return crypto.timingSafeEqual(left, right)
}

/**
 * Cron endpoint uchun auth: Authorization Bearer yoki X-Cron-Secret header.
 * Secret query string orqali uzatilmaydi.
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
    logger.warn(
      "[cron-auth] Unauthorized: no token (Authorization Bearer or X-Cron-Secret). Check proxy/edge does not strip headers."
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
