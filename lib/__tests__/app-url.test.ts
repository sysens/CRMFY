import { afterEach, describe, expect, it, vi } from "vitest"

import { resolveAppUrl } from "@/lib/server/app-url"

describe("resolveAppUrl", () => {
  afterEach(() => {
    delete process.env.APP_URL
    delete process.env.NEXT_PUBLIC_APP_URL
  })

  it("prefers APP_URL and trims trailing slash", () => {
    process.env.APP_URL = "https://crmfy.uz/"

    const url = resolveAppUrl({
      headers: new Headers({
        host: "localhost:3000",
      }),
      nextUrl: new URL("http://localhost:3000/api/admin/users"),
    })

    expect(url).toBe("https://crmfy.uz")
  })

  it("uses forwarded host and protocol when APP_URL is missing", () => {
    const url = resolveAppUrl({
      headers: new Headers({
        "x-forwarded-host": "crmfy.uz",
        "x-forwarded-proto": "https",
        host: "localhost:3000",
      }),
      nextUrl: new URL("http://localhost:3000/api/admin/users"),
    })

    expect(url).toBe("https://crmfy.uz")
  })

  it("fails closed in production when APP_URL is missing instead of trusting Host headers", () => {
    vi.stubEnv("NODE_ENV", "production")
    try {
      expect(() =>
        resolveAppUrl({
          headers: new Headers({
            "x-forwarded-host": "attacker.example",
            host: "attacker.example",
          }),
          nextUrl: new URL("https://attacker.example/api/auth/forgot"),
        })
      ).toThrow(/APP_URL/)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it("ignores Host headers in production when APP_URL is configured", () => {
    vi.stubEnv("NODE_ENV", "production")
    process.env.APP_URL = "https://crmfy.uz"
    try {
      const url = resolveAppUrl({
        headers: new Headers({ "x-forwarded-host": "attacker.example", host: "attacker.example" }),
        nextUrl: new URL("https://attacker.example/api/auth/forgot"),
      })
      expect(url).toBe("https://crmfy.uz")
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it("falls back to request origin when forwarded headers are unavailable", () => {
    const url = resolveAppUrl({
      headers: new Headers({
        host: "localhost:3000",
      }),
      nextUrl: new URL("http://localhost:3000/api/admin/users"),
    })

    expect(url).toBe("http://localhost:3000")
  })
})
