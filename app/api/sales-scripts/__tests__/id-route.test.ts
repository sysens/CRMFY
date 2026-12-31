import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest, NextResponse } from "next/server"

const mockAuth = {
  user: { id: "user-1", email: "admin@gmail.com", name: "Admin", isAdmin: false },
  workspace: { id: "ws-1", name: "Acme" },
  member: { role: "admin", workspaceId: "ws-1", userId: "user-1" },
  membership: { role: "admin", workspaceId: "ws-1", userId: "user-1" },
  db: {},
}

const mocks = vi.hoisted(() => ({
  hasResourceActionForAuth: vi.fn(),
  salesScriptService: {
    getById: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
}))

// Haqiqiy withAuth kabi: params allaqachon resolve qilingan holda 3-argument sifatida beriladi.
vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (handler: (req: NextRequest, auth: unknown, params: unknown) => Promise<NextResponse>) =>
    async (req: NextRequest, context?: { params: Promise<unknown> }) =>
      handler(req, mockAuth, context ? await context.params : {}),
}))

vi.mock("@/lib/server/permissions", () => ({
  hasResourceActionForAuth: mocks.hasResourceActionForAuth,
}))

vi.mock("@/lib/server/services/sales-script/sales-script.service", () => ({
  salesScriptService: mocks.salesScriptService,
}))

const script = { id: "script-1", name: "Intro", isActive: false, nodes: [] }

function context(id: string) {
  return { params: Promise.resolve({ id }) }
}

describe("sales-scripts/[id] route params", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.hasResourceActionForAuth.mockResolvedValue(true)
    mocks.salesScriptService.getById.mockResolvedValue(script)
    mocks.salesScriptService.update.mockResolvedValue({ ...script, name: "Updated" })
    mocks.salesScriptService.delete.mockResolvedValue(true)
  })

  it("PATCH reads the script id from the resolved params", async () => {
    const { PATCH } = await import("@/app/api/sales-scripts/[id]/route")
    const response = await PATCH(
      new NextRequest("http://localhost:3000/api/sales-scripts/script-1", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Updated" }),
      }),
      context("script-1")
    )

    expect(response.status).toBe(200)
    expect(mocks.salesScriptService.update).toHaveBeenCalledWith("ws-1", "script-1", { name: "Updated" })
  })

  it("PATCH publishes only a script that has a start step", async () => {
    const { PATCH } = await import("@/app/api/sales-scripts/[id]/route")
    const step = (id: string, parentId: string | null) => ({ id, parentId, type: "question", title: "Savol", content: "Matn" })
    const save = async (isActive: boolean, nodes: unknown[]) =>
      (
        await PATCH(
          new NextRequest("http://localhost:3000/api/sales-scripts/script-1", {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ isActive, nodes }),
          }),
          context("script-1")
        )
      ).status

    expect(await save(true, [step("a", "b"), step("b", "a")])).toBe(400)
    expect(await save(false, [step("a", "b"), step("b", "a")])).toBe(200)
    expect(await save(true, [step("a", null), step("b", "a")])).toBe(200)
  })

  it("DELETE is scoped to the workspace and uses the resolved id", async () => {
    const { DELETE } = await import("@/app/api/sales-scripts/[id]/route")
    const response = await DELETE(
      new NextRequest("http://localhost:3000/api/sales-scripts/script-1", { method: "DELETE" }),
      context("script-1")
    )

    expect(response.status).toBe(200)
    expect(mocks.salesScriptService.delete).toHaveBeenCalledWith("ws-1", "script-1")
  })

  it("GET returns 404 for scripts outside the workspace", async () => {
    mocks.salesScriptService.getById.mockResolvedValue(null)
    const { GET } = await import("@/app/api/sales-scripts/[id]/route")
    const response = await GET(new NextRequest("http://localhost:3000/api/sales-scripts/other"), context("other"))

    expect(response.status).toBe(404)
    expect(mocks.salesScriptService.getById).toHaveBeenCalledWith("ws-1", "other")
  })
})
