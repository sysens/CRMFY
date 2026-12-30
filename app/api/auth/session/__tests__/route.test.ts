import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

import { GET } from "../route"

const {
  getAuthMock,
  checkRateLimitMock,
  getRateLimitHeadersMock,
} = vi.hoisted(() => ({
  getAuthMock: vi.fn(),
  checkRateLimitMock: vi.fn(),
  getRateLimitHeadersMock: vi.fn(),
}))

vi.mock("@/lib/server/auth", () => ({
  getAuth: getAuthMock,
}))

vi.mock("@/lib/server/rate-limit", () => ({
  checkRateLimit: checkRateLimitMock,
  getIP: vi.fn(() => "127.0.0.1"),
  getRateLimitHeaders: getRateLimitHeadersMock,
  resolveRateLimitOnError: vi.fn((strategy: "allow" | "deny" | "memory-fallback") => strategy),
}))

vi.mock("@/lib/server/logger", () => ({
  logger: {
    error: vi.fn(),
  },
}))

describe("GET /api/auth/session", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    checkRateLimitMock.mockResolvedValue({
      allowed: true,
      remaining: 29,
      resetAt: new Date("2030-01-01T00:00:00.000Z"),
      retryAfter: 0,
    })
    getRateLimitHeadersMock.mockReturnValue({})
  })

  it("returns unauthenticated when getAuth returns null", async () => {
    getAuthMock.mockResolvedValue(null)

    const response = await GET(new NextRequest("http://localhost:3000/api/auth/session"))
    const payload = await response.json()

    expect(response.status).toBe(200)
    expect(payload).toEqual({ authenticated: false })
    expect(getAuthMock).toHaveBeenCalledOnce()
  })

  it("does not report a signed-out user when the session could not be checked", async () => {
    getAuthMock.mockRejectedValue(new Error("Can't reach database server"))

    const response = await GET(new NextRequest("http://localhost:3000/api/auth/session"))

    expect(response.status).toBe(503)
    expect(await response.json()).not.toHaveProperty("authenticated")
  })

  it("returns authenticated session details from getAuth", async () => {
    getAuthMock.mockResolvedValue({
      session: {
        id: "sess-1",
        userId: "user-1",
        workspaceId: "ws-1",
        ipAddress: "127.0.0.1",
        userAgent: "test-agent",
        expiresAt: new Date("2030-01-01T00:00:00.000Z"),
      },
      user: {
        id: "user-1",
        email: "user@example.com",
        name: "User",
        avatarUrl: null,
        isAdmin: true,
        createdAt: new Date("2020-01-01T00:00:00.000Z"),
      },
      workspace: null,
      membership: null,
    })

    const response = await GET(new NextRequest("http://localhost:3000/api/auth/session"))
    const payload = await response.json()

    expect(response.status).toBe(200)
    expect(payload).toEqual({
      authenticated: true,
      user: {
        id: "user-1",
        email: "user@example.com",
        name: "User",
        isAdmin: true,
      },
    })
    expect(getAuthMock).toHaveBeenCalledOnce()
  })
})
