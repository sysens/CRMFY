import { describe, expect, it, vi, afterEach, beforeEach } from "vitest"
import { NextRequest, NextResponse } from "next/server"

import {
  clearAllAuthCookies,
  getRefreshToken,
  getSessionId,
  setRefreshCookie,
  setSessionCookie,
  shouldUseSecureCookies,
} from "@/lib/server/auth/cookies"

// Dasturchining .env fayli natijani o'zgartirmasin.
beforeEach(() => {
  for (const name of ["AUTH_COOKIE_SECURE", "APP_URL", "TRUST_PROXY_HEADERS"]) vi.stubEnv(name, undefined)
})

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

  it.each([
    { override: "1", secure: true },
    { override: "true", secure: true },
    { override: " YES ", secure: true },
    { override: "on", secure: true },
    { override: "0", secure: false },
    { override: "false", secure: false },
    { override: "no", secure: false },
    { override: "OFF", secure: false },
  ])('AUTH_COOKIE_SECURE="$override" wins over the environment', ({ override, secure }) => {
    vi.stubEnv("AUTH_COOKIE_SECURE", override)

    vi.stubEnv("NODE_ENV", "development")
    expect(shouldUseSecureCookies()).toBe(secure)
    vi.stubEnv("NODE_ENV", "production")
    expect(shouldUseSecureCookies(new NextRequest("https://crm.example.com/api/test"))).toBe(secure)
  })

  it.each([
    { nodeEnv: "development", secure: false },
    { nodeEnv: "production", secure: true },
  ])("ignores an unreadable AUTH_COOKIE_SECURE in $nodeEnv", ({ nodeEnv, secure }) => {
    vi.stubEnv("AUTH_COOKIE_SECURE", "maybe")
    vi.stubEnv("NODE_ENV", nodeEnv)

    expect(shouldUseSecureCookies(new NextRequest("https://crm.example.com/api/test"))).toBe(secure)
  })

  it.each([
    { url: "https://crm.example.com/", host: undefined, secure: true },
    { url: "http://crm.example.com/", host: undefined, secure: false },
    { url: "https://crm.example.com/", host: "crm.example.com:8443", secure: true },
    { url: "https://crm.example.com/", host: "localhost:3000", secure: false },
    { url: "https://crm.example.com/", host: "127.0.0.1", secure: false },
    { url: "https://crm.example.com/", host: "[::1]:3000", secure: false },
    { url: "https://crm.example.com/", host: "[2001:db8::1]:3000", secure: true },
    { url: "https://crm.example.com/", host: "Office.LOCAL", secure: false },
    // Mahalliy nomga o'xshash begona domen himoyani o'chirmasligi kerak
    { url: "https://crm.example.com/", host: "localhost.example.com", secure: true },
    { url: "https://crm.example.com/", host: "[::1", secure: true },
    // Yaroqsiz host e'tiborsiz qoladi, so'rov manzili ishlatiladi
    { url: "https://localhost/", host: ":3000", secure: false },
  ])("production request to $url with host $host -> secure=$secure", ({ url, host, secure }) => {
    vi.stubEnv("NODE_ENV", "production")
    const request = new NextRequest(url, { headers: host ? { host } : undefined })

    expect(shouldUseSecureCookies(request)).toBe(secure)
  })

  it.each([
    { url: "http://app.internal:3000/", proto: "https", forwardedHost: undefined, secure: true },
    { url: "http://app.internal:3000/", proto: " HTTPS , http", forwardedHost: undefined, secure: true },
    { url: "https://app.internal:3000/", proto: "http", forwardedHost: "crm.example.com", secure: false },
    { url: "http://app.internal:3000/", proto: "https", forwardedHost: "localhost:3000, crm.example.com", secure: false },
    // Proto noma'lum bo'lsa, so'rovning o'z protokoli ishlatiladi
    { url: "http://app.internal:3000/", proto: undefined, forwardedHost: "crm.example.com", secure: false },
    { url: "https://app.internal:3000/", proto: "wss", forwardedHost: "crm.example.com", secure: true },
  ])("trusted proxy to $url with proto $proto and host $forwardedHost -> secure=$secure", ({ url, proto, forwardedHost, secure }) => {
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("TRUST_PROXY_HEADERS", "true")
    const headers = new Headers({ host: "app.internal:3000" })
    if (proto) headers.set("x-forwarded-proto", proto)
    if (forwardedHost) headers.set("x-forwarded-host", forwardedHost)

    expect(shouldUseSecureCookies(new NextRequest(url, { headers }))).toBe(secure)
  })

  it.each([
    { appUrl: undefined, secure: true },
    { appUrl: "https://crm.example.com", secure: true },
    { appUrl: " HTTP://crm.example.com", secure: false },
  ])("without a request uses APP_URL $appUrl -> secure=$secure", ({ appUrl, secure }) => {
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("APP_URL", appUrl)

    expect(shouldUseSecureCookies()).toBe(secure)
  })
})

describe("auth cookies", () => {
  const expiresAt = new Date("2026-04-01T00:00:00.000Z")
  const attributes = { httpOnly: true, sameSite: "strict", path: "/" }

  it.each([
    { url: "https://crm.example.com/", secure: true },
    { url: "http://crm.example.com/", secure: false },
  ])("sets both cookies as httpOnly and strict for $url", ({ url, secure }) => {
    vi.stubEnv("NODE_ENV", "production")
    const request = new NextRequest(url)
    const response = new NextResponse()

    setSessionCookie(response, "sid-1", expiresAt, request)
    setRefreshCookie(response, "rid-1", expiresAt, request)

    expect(response.cookies.getAll()).toEqual([
      { name: "sid", value: "sid-1", ...attributes, secure, expires: expiresAt },
      { name: "rid", value: "rid-1", ...attributes, secure, expires: expiresAt },
    ])
  })

  it('makes the session cookie end with the browser when "remember me" is off', () => {
    const response = new NextResponse()

    setSessionCookie(response, "sid-1", null)

    const header = response.headers.get("set-cookie")
    expect(header).toContain("sid=sid-1")
    expect(header).not.toMatch(/expires|max-age/i)
  })

  it("clears both cookies with the same attributes and a past date", () => {
    vi.stubEnv("NODE_ENV", "production")
    const response = new NextResponse()

    clearAllAuthCookies(response, new NextRequest("https://crm.example.com/"))

    const cleared = { value: "", ...attributes, secure: true, expires: new Date(0) }
    expect(response.cookies.getAll()).toEqual([
      { name: "sid", ...cleared },
      { name: "rid", ...cleared },
    ])
  })

  it.each([
    { cookie: "sid=sid-1; rid=rid-1", sid: "sid-1", rid: "rid-1" },
    { cookie: "sid=sid-1", sid: "sid-1", rid: undefined },
    { cookie: "rid=rid-1", sid: undefined, rid: "rid-1" },
  ])('reads the ids from "$cookie"', ({ cookie, sid, rid }) => {
    const request = new NextRequest("https://crm.example.com/", { headers: { cookie } })

    expect(getSessionId(request)).toBe(sid)
    expect(getRefreshToken(request)).toBe(rid)
  })
})
