import { afterEach, describe, expect, it, vi } from "vitest"

import { extractRequestContext } from "@/lib/server/auth/request-context"

describe("extractRequestContext", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    delete process.env.TRUST_PROXY_HEADERS
    vi.restoreAllMocks()
  })

  it("uses trusted forwarded headers in production-like proxy requests", () => {
    vi.stubEnv("NODE_ENV", "production")

    const request = new Request("https://crmfy.uz/api/test", {
      headers: new Headers({
        "cf-ray": "test-cf-ray",
        "x-forwarded-for": "198.51.100.10, 10.0.0.1",
        "x-forwarded-proto": "https",
        "x-forwarded-host": "crmfy.uz",
        "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
      }),
    })

    const context = extractRequestContext(request)

    expect(context.ipAddress).toBe("198.51.100.10")
    expect(context.userAgent).toContain("Mozilla/5.0")
  })

  it("falls back to unknown when no trusted client ip is available", () => {
    vi.stubEnv("NODE_ENV", "development")

    const request = new Request("http://localhost:3000/api/test", {
      headers: new Headers({
        "x-forwarded-for": "198.51.100.10, 10.0.0.1",
        "user-agent": "curl/8.0.0",
      }),
    })

    const context = extractRequestContext(request)

    expect(context.ipAddress).toBe("unknown")
    expect(context.userAgent).toBe("curl/8.0.0")
  })
})
