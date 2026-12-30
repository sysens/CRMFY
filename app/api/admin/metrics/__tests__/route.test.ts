import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

type MockAuthContext = {
  user: { id: string; isAdmin: boolean }
}

const getAuthMock = vi.fn<() => Promise<MockAuthContext | null>>()

vi.mock("@/lib/server/auth", () => ({
  getAuth: () => getAuthMock(),
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    $queryRaw: vi.fn(() => Promise.resolve([{ version: "PostgreSQL 16.4 (Debian 16.4-1) on x86_64" }])),
    user: { count: vi.fn(() => Promise.resolve(1)) },
    workspace: { count: vi.fn(() => Promise.resolve(1)) },
    deal: { count: vi.fn(() => Promise.resolve(1)) },
    contact: { count: vi.fn(() => Promise.resolve(1)) },
    task: { count: vi.fn(() => Promise.resolve(1)) },
    session: { count: vi.fn(() => Promise.resolve(1)) },
  },
  getCircuitBreakerStatus: vi.fn(() => ({ canRetry: true, state: "closed", failures: 0 })),
  getPoolConfig: vi.fn(() => ({ max: 10, min: 1 })),
}))

vi.mock("@/lib/server/redis", () => ({
  redis: {
    get: vi.fn(() => Promise.resolve(null)),
  },
  healthCheck: vi.fn(() => Promise.resolve(false)),
}))

describe("admin metrics route", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("returns 401 when auth is missing", async () => {
    getAuthMock.mockResolvedValueOnce(null)

    const { GET } = await import("@/app/api/admin/metrics/route")
    const response = await GET(new NextRequest("http://localhost:3000/api/admin/metrics"))

    expect(response.status).toBe(401)
  })

  it("returns 403 for non-admin users even with a valid session", async () => {
    getAuthMock.mockResolvedValueOnce({
      user: { id: "user-1", isAdmin: false },
    })

    const { GET } = await import("@/app/api/admin/metrics/route")
    const response = await GET(new NextRequest("http://localhost:3000/api/admin/metrics"))

    expect(response.status).toBe(403)
  })

  it("reports an unreachable cache and the database version number", async () => {
    getAuthMock.mockResolvedValueOnce({ user: { id: "admin-1", isAdmin: true } })

    const { GET } = await import("@/app/api/admin/metrics/route")
    const response = await GET(new NextRequest("http://localhost:3000/api/admin/metrics"))
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body.cache.connected).toBe(false)
    expect(body.database.version).toBe("PostgreSQL 16.4")
  })
})
