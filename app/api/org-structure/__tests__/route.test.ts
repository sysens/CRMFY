import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest, NextResponse } from "next/server"

const service = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn(), listSnapshot: vi.fn() }))

vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (handler: (req: NextRequest, auth: unknown, params: { id: string }) => Promise<NextResponse>) =>
    (req: NextRequest) => handler(req, { workspace: { id: "ws-1" } }, { id: "unit-1" }),
}))
vi.mock("@/lib/server/permissions", () => ({ hasResourceActionForAuth: vi.fn(async () => true) }))
vi.mock("@/lib/server/services", () => ({ orgStructureService: service }))

import { GET, POST } from "@/app/api/org-structure/route"
import { PATCH } from "@/app/api/org-structure/[id]/route"
import { hasResourceActionForAuth } from "@/lib/server/permissions"

const request = (method: string, body: unknown) =>
  new NextRequest("http://localhost/api/org-structure", { method, body: JSON.stringify(body) })

describe("org structure sort order", () => {
  beforeEach(() => vi.clearAllMocks())

  it("rejects numbers that do not fit the database column with a clear message", async () => {
    const created = await POST(request("POST", { type: "DEPARTMENT", name: "Sotuv", sortOrder: 99999999999 }))
    const updated = await (PATCH as unknown as typeof POST)(request("PATCH", { sortOrder: -99999999999 }))

    expect(created.status).toBe(400)
    expect((await created.json()).error).toBe("Tartib raqami 100000 dan oshmasin")
    expect(updated.status).toBe(400)
    expect((await updated.json()).error).toBe("Tartib raqami -100000 dan kichik bo'lmasin")
    expect(service.create).not.toHaveBeenCalled()
    expect(service.update).not.toHaveBeenCalled()
  })

  it("accepts a normal sort order", async () => {
    service.create.mockResolvedValue({ id: "unit-1" })

    expect((await POST(request("POST", { type: "DEPARTMENT", name: "Sotuv", sortOrder: 5 }))).status).toBe(201)
    expect(service.create).toHaveBeenCalledWith(expect.objectContaining({ workspaceId: "ws-1", sortOrder: 5 }))
  })
})

it("GET is open to members:view, which the Xodimlar tab needs, but not to other rights", async () => {
  service.listSnapshot.mockResolvedValue({ flatUnits: [] })
  const get = (granted: string) => {
    vi.mocked(hasResourceActionForAuth).mockImplementation(async (_auth, resource) => resource === granted)
    return GET(new NextRequest("http://localhost/api/org-structure"))
  }

  expect((await get("settings")).status).toBe(200)
  expect((await get("members")).status).toBe(200)
  expect((await get("deals")).status).toBe(403)
})
