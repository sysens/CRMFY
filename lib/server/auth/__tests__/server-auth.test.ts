import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { CachedSession } from "@/lib/server/auth/redis-session"

const { cookieStore, requestHeaders, getRedisSession, extendSession } = vi.hoisted(() => ({
  cookieStore: new Map<string, { value: string }>(),
  requestHeaders: { current: new Headers() },
  getRedisSession: vi.fn(),
  extendSession: vi.fn(),
}))

vi.mock("next/headers", () => ({
  cookies: async () => cookieStore,
  headers: async () => requestHeaders.current,
}))
vi.mock("@/lib/server/auth/redis-session", () => ({ getRedisSession, extendSession }))

import { getServerSideAuth } from "@/lib/server/auth/server-auth"

const NOW = Date.UTC(2026, 0, 1)
const HOUR = 60 * 60 * 1000
const ANONYMOUS = { isAuthenticated: false, session: null, user: null, workspace: null, membership: null }

function buildSession(expiresInMs: number): CachedSession {
  return {
    session: {
      id: "sid-1",
      userId: "user-1",
      workspaceId: "ws-1",
      ipAddress: "198.51.100.10",
      userAgent: "Mozilla/5.0 (Windows NT 10.0)",
      createdAt: new Date(NOW - HOUR).toISOString(),
      expiresAt: new Date(NOW + expiresInMs).toISOString(),
      rotatedAt: new Date(NOW - HOUR).toISOString(),
    },
    user: {
      id: "user-1",
      email: "user@example.com",
      name: "Test User",
      avatarUrl: null,
      isAdmin: false,
      createdAt: new Date(NOW - HOUR).toISOString(),
    },
    workspace: null,
    membership: { workspaceId: "ws-1", userId: "user-1", role: "manager", branchId: null, departmentId: null },
  }
}

describe("getServerSideAuth", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW })
    vi.resetAllMocks()
    vi.stubEnv("TRUST_PROXY_HEADERS", "true")
    vi.stubEnv("TRUSTED_PROXY_HOPS", undefined)
    vi.stubEnv("TRUST_CLOUDFLARE", undefined)
    cookieStore.clear()
    cookieStore.set("sid", { value: "sid-1" })
    requestHeaders.current = new Headers({
      "user-agent": "Mozilla/5.0 (Windows NT 10.0)",
      "x-forwarded-for": "198.51.100.10",
    })
    extendSession.mockResolvedValue(true)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
  })

  it("is anonymous without a session cookie and does not query Redis", async () => {
    cookieStore.clear()
    expect(await getServerSideAuth()).toEqual(ANONYMOUS)
    expect(getRedisSession).not.toHaveBeenCalled()
  })

  it("is anonymous when the session no longer exists", async () => {
    getRedisSession.mockResolvedValue(null)
    expect(await getServerSideAuth()).toEqual(ANONYMOUS)
    expect(getRedisSession).toHaveBeenCalledWith("sid-1")
  })

  it("rejects a stolen cookie used from another network with another client", async () => {
    getRedisSession.mockResolvedValue(buildSession(1000))
    requestHeaders.current = new Headers({ "user-agent": "curl/8.0.0", "x-forwarded-for": "203.0.113.5" })

    expect(await getServerSideAuth()).toEqual(ANONYMOUS)
    // Begona so'rov sessiya muddatini uzaytira olmaydi.
    expect(extendSession).not.toHaveBeenCalled()
  })

  it("keeps the user signed in when only the network changes", async () => {
    const stored = buildSession(2 * HOUR)
    getRedisSession.mockResolvedValue(stored)
    requestHeaders.current.set("x-forwarded-for", "203.0.113.5")

    expect(await getServerSideAuth()).toEqual({ isAuthenticated: true, ...stored })
  })

  it.each([
    { name: "more than an hour is left", expiresInMs: HOUR + 1, extended: false },
    { name: "exactly an hour is left", expiresInMs: HOUR, extended: false },
    { name: "less than an hour is left", expiresInMs: HOUR - 1, extended: true },
  ])("extends the session only near expiry: $name", async ({ expiresInMs, extended }) => {
    getRedisSession.mockResolvedValue(buildSession(expiresInMs))

    expect((await getServerSideAuth()).isAuthenticated).toBe(true)
    expect(extendSession.mock.calls).toEqual(extended ? [["sid-1"]] : [])
  })

  it("stays authenticated when extending the session fails", async () => {
    const stored = buildSession(1000)
    getRedisSession.mockResolvedValue(stored)
    extendSession.mockRejectedValue(new Error("redis unavailable"))

    expect(await getServerSideAuth()).toEqual({ isAuthenticated: true, ...stored })
  })
})
