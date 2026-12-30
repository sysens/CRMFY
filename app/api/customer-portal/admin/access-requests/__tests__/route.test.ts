import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  count: vi.fn(),
  findMany: vi.fn(),
  hasPermission: vi.fn(),
}))

vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (handler: (req: NextRequest, auth: unknown) => Promise<Response>) => (req: NextRequest) =>
    handler(req, { user: { id: "admin-1" }, workspace: { id: "ws-1" } }),
}))
vi.mock("@/lib/server/db", () => ({
  prisma: { customerPortalAccessGrant: { count: mocks.count, findMany: mocks.findMany } },
}))
vi.mock("@/lib/server/permissions", () => ({ hasResourceActionForAuth: mocks.hasPermission }))

import { GET } from "../route"

const get = (query = "") =>
  (GET as unknown as (req: NextRequest) => Promise<Response>)(
    new NextRequest(`http://localhost/api/customer-portal/admin/access-requests${query}`)
  )

describe("GET /api/customer-portal/admin/access-requests", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.hasPermission.mockResolvedValue(true)
    mocks.findMany.mockResolvedValue([
      { id: "grant-1", status: "pending", requestedAt: new Date("2026-05-01T10:00:00.000Z"), decidedAt: null },
    ])
    mocks.count.mockImplementation(async ({ where }: { where: { status?: string } }) => (where.status ? 120 : 250))
  })

  it("returns the requested page with workspace-wide totals", async () => {
    const response = await get("?page=3")

    expect(await response.json()).toMatchObject({ requests: [{ id: "grant-1" }], total: 250, pendingCount: 120 })
    expect(mocks.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { workspaceId: "ws-1" }, skip: 200, take: 100 })
    )
    expect(mocks.count).toHaveBeenCalledWith({ where: { workspaceId: "ws-1", status: "pending" } })
  })

  it.each(["?page=0", "?limit=1000", "?page=abc"])("rejects %s", async (query) => {
    expect((await get(query)).status).toBe(400)
    expect(mocks.findMany).not.toHaveBeenCalled()
  })

  it("requires settings:view", async () => {
    mocks.hasPermission.mockResolvedValue(false)

    expect((await get()).status).toBe(403)
    expect(mocks.findMany).not.toHaveBeenCalled()
  })
})
