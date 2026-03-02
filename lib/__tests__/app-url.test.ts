import { afterEach, describe, expect, it } from "vitest"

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
