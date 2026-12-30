import { NextRequest } from "next/server"
import { expect, it, vi } from "vitest"

const { findFirst } = vi.hoisted(() => ({ findFirst: vi.fn() }))

vi.mock("@/lib/server/auth", () => ({
  getAuth: async () => ({
    workspace: { id: "ws-1" },
    user: { id: "user-1" },
    session: { workspaceId: "ws-1", userId: "user-1" },
    membership: { role: "custom" },
  }),
}))
vi.mock("@/lib/server/csrf", () => ({ validateCsrfToken: async () => ({ valid: true }) }))
vi.mock("@/lib/server/db", () => ({ prisma: { channelAccount: { findFirst } } }))
vi.mock("@/lib/server/redis", () => ({ deleteRedisValue: vi.fn(), getRedisValue: vi.fn(), setRedisValue: vi.fn() }))
vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/server/monitoring/activity-alerts", () => ({ notifyIntegrationActivity: vi.fn() }))

import { POST } from "../connect/route"
import { DELETE } from "../status/route"

it("answers 403 to a member who is not an admin", async () => {
  const connect = await POST(
    new NextRequest("http://localhost/api/integrations/facebook/connect", {
      method: "POST",
      body: JSON.stringify({ step: "initiate" }),
    })
  )
  const disconnect = await DELETE(
    new NextRequest("http://localhost/api/integrations/facebook/status", { method: "DELETE" })
  )

  expect([connect.status, disconnect.status]).toEqual([403, 403])
  expect(findFirst).not.toHaveBeenCalled()
})
