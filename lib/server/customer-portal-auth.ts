import { timingSafeEqual } from "crypto"
import { NextRequest, NextResponse } from "next/server"

function normalizePortalSecret(value: string | null | undefined): string {
  const trimmed = value?.replace(/^\uFEFF/, "").trim() ?? ""
  if (trimmed.length < 2) {
    return trimmed
  }

  const first = trimmed[0]
  const last = trimmed[trimmed.length - 1]
  if (
    (first === '"' && last === '"') ||
    (first === "'" && last === "'") ||
    (first === "`" && last === "`")
  ) {
    return trimmed.slice(1, -1).trim()
  }

  return trimmed
}

function safeEquals(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left)
  const rightBuffer = Buffer.from(right)

  if (leftBuffer.length !== rightBuffer.length) {
    return false
  }

  return timingSafeEqual(leftBuffer, rightBuffer)
}

export function isCustomerPortalAuthorized(req: NextRequest): boolean {
  const expectedSecret = normalizePortalSecret(process.env.CRMFY_PORTAL_SECRET)
  const providedSecret = normalizePortalSecret(req.headers.get("x-crmfy-portal-secret"))

  if (!expectedSecret || !providedSecret) {
    return false
  }

  return safeEquals(providedSecret, expectedSecret)
}

export function customerPortalUnauthorized() {
  return NextResponse.json({ error: "Unauthorized portal request" }, { status: 401 })
}
