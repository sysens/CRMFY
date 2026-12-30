import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest, NextResponse } from "next/server"

const mocks = vi.hoisted(() => ({ hasResourceActionForAuth: vi.fn(), list: vi.fn() }))

vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (handler: (req: NextRequest, auth: unknown) => Promise<NextResponse>) => (req: NextRequest) =>
    handler(req, { workspace: { id: "ws-1" } }),
}))
vi.mock("@/lib/server/permissions", () => ({ hasResourceActionForAuth: mocks.hasResourceActionForAuth }))
vi.mock("@/lib/server/services/sales-script/sales-script.service", () => ({
  salesScriptService: { list: mocks.list },
}))

import { GET } from "../route"

const get = (query: string) => GET(new NextRequest(`http://localhost:3000/api/sales-scripts${query}`))

describe("GET /api/sales-scripts", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.list.mockResolvedValue([])
    // Oddiy operator: inbox bor, sozlamalar yo'q
    mocks.hasResourceActionForAuth.mockImplementation(async (_auth, resource) => resource === "inbox")
  })

  it("lets an inbox operator read active scripts", async () => {
    expect((await get("?activeOnly=true")).status).toBe(200)
    expect(mocks.list).toHaveBeenCalledWith({ workspaceId: "ws-1", activeOnly: true })
  })

  it("keeps drafts behind settings:view", async () => {
    expect((await get("")).status).toBe(403)
    expect(mocks.list).not.toHaveBeenCalled()
  })
})
