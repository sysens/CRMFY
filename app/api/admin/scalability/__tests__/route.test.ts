import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  sessions: vi.fn(),
  connections: vi.fn(),
}))

vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (handler: (req: NextRequest, auth: unknown) => unknown) => (req: NextRequest) =>
    handler(req, { user: { isAdmin: true } }),
}))
vi.mock("@/lib/server/permissions", () => ({ canViewAnalyticsForAuth: async () => true }))
vi.mock("@/lib/server/telegram-session-manager", () => ({ sessionManager: { getMetrics: mocks.sessions } }))
vi.mock("@/lib/server/db", () => ({ prisma: {}, getConnectionMetrics: mocks.connections }))
vi.mock("@/lib/server/redis", () => ({
  redis: {},
  healthCheck: async () => true,
  getLocalCacheStats: () => ({ size: 3, maxSize: 100, redisHealthy: true }),
}))

import { GET } from "@/app/api/admin/scalability/route"

const get = async () => {
  const response = await (GET as unknown as (req: NextRequest) => Promise<Response>)(
    new NextRequest("http://localhost:3000/api/admin/scalability")
  )
  return response.json()
}

describe("scalability report", () => {
  beforeEach(() => {
    vi.unstubAllEnvs()
    vi.stubEnv("DATABASE_READ_REPLICA_URL", "")
    mocks.sessions.mockResolvedValue({ total_sessions: 3, valid_sessions: 2, invalid_sessions: 1 })
    mocks.connections.mockResolvedValue({ primary: true, replica: true, activeConnections: 4, idleConnections: 6 })
  })

  it("shows real Telegram sessions and database connections, and no replica when none is configured", async () => {
    const body = await get()

    expect(body.scalability.telegramSessions).toEqual({ total: 3, connected: 2, disconnected: 1 })
    expect(body.scalability.database).toEqual({
      primaryConnected: true,
      replicaConnected: null,
      activeConnections: 4,
      idleConnections: 6,
    })
    expect(body.health.database).toEqual({ primary: true, replica: null })
  })

  it("still answers during a database outage and reports it", async () => {
    vi.stubEnv("DATABASE_READ_REPLICA_URL", "postgresql://replica")
    mocks.sessions.mockRejectedValue(new Error("database is down"))
    mocks.connections.mockResolvedValue({ primary: false, replica: false, activeConnections: 0, idleConnections: 0 })

    const body = await get()

    expect(body.health).toEqual({ database: { primary: false, replica: false }, redis: true })
    expect(body.scalability.telegramSessions).toBeNull()
  })
})
