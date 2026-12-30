import { expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  store: new Map<string, unknown>(),
  version: 1,
  fetchHeatmap: vi.fn(),
}))

vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (handler: (req: NextRequest, auth: unknown) => Promise<Response>) => (req: NextRequest) =>
    handler(req, { workspace: { id: "ws-1" }, user: { id: "admin-1" } }),
}))
vi.mock("@/lib/server/cache", () => ({
  getDashboardCacheVersion: async () => mocks.version,
  withSWRCache: async (key: string, _options: unknown, query: () => Promise<unknown>) => {
    if (!mocks.store.has(key)) mocks.store.set(key, await query())
    return mocks.store.get(key)
  },
}))
vi.mock("@/lib/server/services/dashboard/access", () => ({
  resolveDashboardAccess: async () => ({ canManageWorkspace: true }),
  scopeKey: () => "all",
}))
vi.mock("@/lib/server/services/dashboard/presence-heatmap", () => ({ fetchEmployeePresenceHeatmap: mocks.fetchHeatmap }))
vi.mock("@/lib/server/services/analytics/workspace-time-zone", () => ({ getWorkspaceTimeZone: async () => "Asia/Tashkent" }))

import { GET } from "@/app/api/dashboard/presence-heatmap/route"

it("drops the cached employee list when the dashboard cache version is bumped", async () => {
  const get = GET as unknown as (req: NextRequest) => Promise<Response>
  const names = async () =>
    JSON.stringify(await (await get(new NextRequest("http://localhost/api/dashboard/presence-heatmap"))).json())

  mocks.fetchHeatmap.mockResolvedValueOnce({ year: 2026, employees: [{ userId: "u-1", name: "Aziz" }] })
  expect(await names()).toContain("Aziz")
  expect(await names()).toContain("Aziz")
  expect(mocks.fetchHeatmap).toHaveBeenCalledTimes(1)

  // A'zo olib tashlanganda members route versiyani oshiradi
  mocks.version = 2
  mocks.fetchHeatmap.mockResolvedValueOnce({ year: 2026, employees: [] })
  expect(await names()).not.toContain("Aziz")
})
