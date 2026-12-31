import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

type DnsLookupCallback = (error: NodeJS.ErrnoException | null, address: string, family: number) => void

const mocks = vi.hoisted(() => ({
  getAuth: vi.fn(),
  dnsLookup: vi.fn(
    (
      _hostname: string,
      optionsOrCallback: DnsLookupCallback | object,
      maybeCallback?: DnsLookupCallback
    ) => {
      const callback = typeof optionsOrCallback === "function" ? optionsOrCallback : maybeCallback
      callback?.(null, "104.18.1.1", 4)
    }
  ),
}))

vi.mock("@/lib/server/auth", () => ({
  getAuth: mocks.getAuth,
}))

vi.mock("dns", () => ({
  default: {
    lookup: mocks.dnsLookup,
  },
  lookup: mocks.dnsLookup,
}))

vi.mock("@/lib/server/logger", () => ({
  logger: {
    debug: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  },
}))

describe("GET /api/media/proxy", () => {
  const originalPublicDomain = process.env.R2_PUBLIC_DOMAIN

  beforeEach(() => {
    vi.clearAllMocks()
    process.env.R2_PUBLIC_DOMAIN = "https://cdn.crmfy.test"
    mocks.getAuth.mockResolvedValue({
      user: { id: "user-1" },
      workspace: { id: "ws-1" },
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    if (originalPublicDomain) {
      process.env.R2_PUBLIC_DOMAIN = originalPublicDomain
      return
    }
    delete process.env.R2_PUBLIC_DOMAIN
  })

  it("sends public R2 URLs to the site's own file address", async () => {
    const fetchMock = vi.fn()
    vi.stubEnv("NEXT_PUBLIC_FILES_ORIGIN", "https://cdn.crmfy.test")
    vi.stubGlobal("fetch", fetchMock)

    const { GET } = await import("@/app/api/media/proxy/route")

    const response = await GET(
      new NextRequest(
        "http://localhost:3000/api/media/proxy?url=" +
          encodeURIComponent("https://pub-example123.r2.dev/uploads/ws-1/avatar.jpg")
      )
    )

    expect(response.status).toBe(307)
    expect(response.headers.get("location")).toBe("/api/media/storage?key=uploads%2Fws-1%2Favatar.jpg")
    expect(response.headers.get("cache-control")).toBe("public, max-age=31536000, immutable")
    expect(fetchMock).not.toHaveBeenCalled()
  }, 10000)

  it("refuses r2.dev addresses when no public domain is configured", async () => {
    delete process.env.R2_PUBLIC_DOMAIN
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    const { GET } = await import("@/app/api/media/proxy/route")

    const response = await GET(
      new NextRequest(
        "http://localhost:3000/api/media/proxy?url=" + encodeURIComponent("https://pub-example123.r2.dev/a.jpg")
      )
    )

    expect(response.status).toBe(400)
    expect(response.headers.get("location")).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
