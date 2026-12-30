import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { extractRequestContext, isRequestContextCompatible } from "@/lib/server/auth/request-context"

describe("extractRequestContext", () => {
  // Dasturchining .env fayli natijani o'zgartirmasin.
  beforeEach(() => {
    for (const name of ["TRUST_PROXY_HEADERS", "TRUSTED_PROXY_HOPS", "TRUST_CLOUDFLARE"]) vi.stubEnv(name, undefined)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    delete process.env.TRUST_PROXY_HEADERS
    vi.restoreAllMocks()
  })

  it("uses trusted forwarded headers in production-like proxy requests", () => {
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("TRUST_PROXY_HEADERS", "true")

    const request = new Request("https://crmfy.uz/api/test", {
      headers: new Headers({
        "x-forwarded-for": "203.0.113.66, 198.51.100.10",
        "x-forwarded-proto": "https",
        "x-forwarded-host": "crmfy.uz",
        "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
      }),
    })

    const context = extractRequestContext(request)

    expect(context.ipAddress).toBe("198.51.100.10")
    expect(context.userAgent).toContain("Mozilla/5.0")
  })

  it("does not trust a client-supplied cf-ray header as proof of a trusted proxy", () => {
    vi.stubEnv("NODE_ENV", "production")

    const request = new Request("https://crmfy.uz/api/test", {
      headers: new Headers({
        "cf-ray": "spoofed-cf-ray",
        "cf-connecting-ip": "203.0.113.5",
        "x-forwarded-for": "198.51.100.10",
        "user-agent": "curl/8.0.0",
      }),
    })

    const context = extractRequestContext(request)

    expect(context.ipAddress).toBe("unknown")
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

  it.each([
    { name: "no request", request: undefined },
    { name: "a null request", request: null },
    { name: "a request without headers", request: new Request("https://crm.example.com/api/test") },
  ])("reports unknown values for $name", ({ request }) => {
    vi.stubEnv("NODE_ENV", "production")
    expect(extractRequestContext(request)).toEqual({ ipAddress: "unknown", userAgent: "unknown" })
  })
})

describe("isRequestContextCompatible", () => {
  const browser = "Mozilla/5.0 (Windows NT 10.0)"
  const stored = { ipAddress: "198.51.100.10", userAgent: browser }

  it.each([
    { name: "nothing changed", current: stored, lenient: true, strict: true },
    { name: "the address changed inside the same /16", current: { ...stored, ipAddress: "198.51.7.1" }, lenient: true, strict: true },
    { name: "the address changed inside the same /8 only", current: { ...stored, ipAddress: "198.18.0.1" }, lenient: true, strict: false },
    { name: "the network changed", current: { ...stored, ipAddress: "203.0.113.5" }, lenient: true, strict: false },
    { name: "the client changed", current: { ...stored, userAgent: "curl/8.0.0" }, lenient: true, strict: false },
    { name: "the network and the client changed", current: { ipAddress: "203.0.113.5", userAgent: "curl/8.0.0" }, lenient: false, strict: false },
    { name: "the current address is unknown", current: { ...stored, ipAddress: "unknown" }, lenient: true, strict: true },
    { name: "the current address is blank", current: { ...stored, ipAddress: " " }, lenient: true, strict: true },
    { name: "the current client is unknown", current: { ...stored, userAgent: "unknown" }, lenient: true, strict: true },
    { name: "the current client is blank", current: { ...stored, userAgent: " " }, lenient: true, strict: false },
  ])("$name: lenient $lenient, strict $strict", ({ current, lenient, strict }) => {
    expect(isRequestContextCompatible(stored, current)).toBe(lenient)
    expect(isRequestContextCompatible(stored, current, { strict: true })).toBe(strict)
    // Saqlangan va joriy tomonlar almashsa ham natija bir xil.
    expect(isRequestContextCompatible(current, stored, { strict: true })).toBe(strict)
  })

  it.each([
    { name: "the client version", before: "curl/8.0.0", after: "CURL/8.9.1 (test)", expected: true },
    { name: "a client name without a product token", before: "/agent-a", after: "/agent-b", expected: false },
  ])("compares only the product name when $name changes", ({ before, after, expected }) => {
    const ipAddress = "198.51.100.10"
    expect(
      isRequestContextCompatible({ ipAddress, userAgent: before }, { ipAddress, userAgent: after }, { strict: true })
    ).toBe(expected)
  })

  it.each([
    { name: "IPv6 addresses of one /64", before: "2001:db8:1:2:a::1", after: "2001:db8:1:2:b::9", expected: true },
    { name: "IPv6 addresses of different /64 networks", before: "2001:db8:1:2:a::1", after: "2001:db8:1:3:a::1", expected: false },
    { name: "shortened and full forms of one /64", before: "2001:db8::1", after: "2001:db8:0:0:5::9", expected: true },
    { name: "shortened addresses of different networks", before: "2001:db8::1", after: "2001:db9::1", expected: false },
    { name: "an IPv4 address in IPv6 form", before: "::ffff:198.51.100.10", after: "198.51.7.1", expected: true },
    { name: "different IPv4 networks in IPv6 form", before: "::ffff:198.51.100.10", after: "::ffff:203.0.113.5", expected: false },
    { name: "different non-IP labels", before: "gateway-a", after: "gateway-b", expected: false },
  ])("matches $name -> $expected", ({ before, after, expected }) => {
    expect(
      isRequestContextCompatible(
        { ipAddress: before, userAgent: browser },
        { ipAddress: after, userAgent: browser },
        { strict: true }
      )
    ).toBe(expected)
  })
})
