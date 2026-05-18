import { NextRequest } from "next/server"
import { afterEach, describe, expect, it } from "vitest"

import { isCustomerPortalAuthorized } from "@/lib/server/customer-portal-auth"

const originalPortalSecret = process.env.CRMFY_PORTAL_SECRET

function makePortalRequest(secret: string | null): NextRequest {
  const headers = new Headers()
  if (secret !== null) {
    headers.set("x-crmfy-portal-secret", secret)
  }

  return new NextRequest("https://crmfy.test/api/customer-portal/profile", { headers })
}

describe("isCustomerPortalAuthorized", () => {
  afterEach(() => {
    if (originalPortalSecret === undefined) {
      delete process.env.CRMFY_PORTAL_SECRET
      return
    }

    process.env.CRMFY_PORTAL_SECRET = originalPortalSecret
  })

  it("accepts matching portal secrets", () => {
    process.env.CRMFY_PORTAL_SECRET = "portal-secret"

    expect(isCustomerPortalAuthorized(makePortalRequest("portal-secret"))).toBe(true)
  })

  it("normalizes pasted quotes, BOM, and surrounding whitespace", () => {
    process.env.CRMFY_PORTAL_SECRET = ' "\uFEFFportal-secret" '

    expect(isCustomerPortalAuthorized(makePortalRequest(" `portal-secret` "))).toBe(true)
  })

  it("rejects missing or different portal secrets", () => {
    process.env.CRMFY_PORTAL_SECRET = "portal-secret"

    expect(isCustomerPortalAuthorized(makePortalRequest("other-secret"))).toBe(false)
    expect(isCustomerPortalAuthorized(makePortalRequest(null))).toBe(false)
  })
})
