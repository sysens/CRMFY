import { timingSafeEqual } from "crypto"
import { NextRequest, NextResponse } from "next/server"

function safeEquals(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left)
  const rightBuffer = Buffer.from(right)

  if (leftBuffer.length !== rightBuffer.length) {
    return false
  }

  return timingSafeEqual(leftBuffer, rightBuffer)
}

export function isCustomerPortalAuthorized(req: NextRequest): boolean {
  const expectedSecret = process.env.CRMFY_PORTAL_SECRET?.trim()
  const providedSecret = req.headers.get("x-crmfy-portal-secret")?.trim() ?? ""

  if (!expectedSecret || !providedSecret) {
    return false
  }

  return safeEquals(providedSecret, expectedSecret)
}

export function customerPortalUnauthorized() {
  return NextResponse.json({ error: "Unauthorized portal request" }, { status: 401 })
}
