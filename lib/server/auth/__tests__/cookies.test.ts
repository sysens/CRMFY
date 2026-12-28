import { describe, expect, it, vi, afterEach } from "vitest"
import { NextRequest } from "next/server"

import { shouldUseSecureCookies } from "@/lib/server/auth/cookies"

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("shouldUseSecureCookies", () => {
  it("ignores forwarded proto and host when proxy headers are not trusted", () => {
    vi.stubEnv("NODE_ENV", "production")

    const request = new NextRequest("http://localhost:3000/api/test", {
      headers: {
        "x-forwarded-proto": "https",
        "x-forwarded-host": "crmfy.uz",
      },
    })

    expect(shouldUseSecureCookies(request)).toBe(false)
  })

  it("accepts forwarded proto and host when the request comes from a trusted proxy", () => {
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("TRUST_PROXY_HEADERS", "true")

    const request = new NextRequest("http://internal.crmfy/api/test", {
      headers: {
        "x-forwarded-proto": "https",
        "x-forwarded-host": "crmfy.uz",
      },
    })

    expect(shouldUseSecureCookies(request)).toBe(true)
  })

  it("does not treat a client-supplied cf-ray header as a trusted proxy", () => {
    vi.stubEnv("NODE_ENV", "production")

    const request = new NextRequest("http://internal.crmfy/api/test", {
      headers: {
        "cf-ray": "spoofed",
        "x-forwarded-proto": "http",
      },
    })

    // Forwarded proto ishonchsiz — so'rov protokoli (http) ishlatiladi.
    expect(shouldUseSecureCookies(request)).toBe(false)
  })
})
