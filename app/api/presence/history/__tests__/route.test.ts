import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({ getHistory: vi.fn(), hasPermissionForAuth: vi.fn() }))

vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (handler: (req: NextRequest, auth: unknown) => unknown) => (req: NextRequest) =>
    handler(req, { user: { id: "me" }, workspace: { id: "ws-1" } }),
}))
vi.mock("@/lib/server/permissions", () => ({ hasPermissionForAuth: mocks.hasPermissionForAuth }))
vi.mock("@/lib/server/services/presence", () => ({ presenceService: { getHistory: mocks.getHistory } }))
vi.mock("@/lib/server/services/analytics/workspace-time-zone", () => ({
  getWorkspaceTimeZone: vi.fn(async () => "Asia/Tashkent"),
}))

import { GET } from "@/app/api/presence/history/route"

const get = (query: string) =>
  (GET as unknown as (req: NextRequest) => Promise<Response>)(
    new NextRequest(`http://localhost/api/presence/history?${query}`)
  )

describe("GET /api/presence/history", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.hasPermissionForAuth.mockResolvedValue(true)
    mocks.getHistory.mockResolvedValue({ logs: [], dailyStats: [] })
  })

  it("reads a date as the whole day in the workspace timezone", async () => {
    expect((await get("from=2026-04-22&to=2026-04-22")).status).toBe(200)
    expect(mocks.getHistory).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: "ws-1",
        from: new Date("2026-04-21T19:00:00.000Z"),
        to: new Date("2026-04-22T18:59:59.999Z"),
      })
    )
  })

  it("rejects an invalid date", async () => {
    expect((await get("from=kecha")).status).toBe(400)
    expect(mocks.getHistory).not.toHaveBeenCalled()
  })

  it("shows only own hours without workspace:manage", async () => {
    mocks.hasPermissionForAuth.mockResolvedValue(false)
    await get("userId=other&from=2026-04-22&to=2026-04-22")
    expect(mocks.getHistory).toHaveBeenCalledWith(expect.objectContaining({ userId: "me" }))
  })
})
