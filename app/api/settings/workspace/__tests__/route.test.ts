import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => {
  const tx = { orgUnit: { updateMany: vi.fn() }, workspace: { update: vi.fn() } }
  return {
    tx,
    prisma: { $transaction: vi.fn((run: (client: typeof tx) => unknown) => run(tx)) },
    updateSessionWorkspace: vi.fn(),
    deleteDbAuthFallbackCache: vi.fn(),
  }
})

vi.mock("@/lib/server/auth", () => ({
  getAuth: vi.fn(async () => ({
    user: { id: "user-1" },
    workspace: { id: "ws-1", name: "Eski nom" },
    membership: { workspaceId: "ws-1", userId: "user-1", role: "admin", branchId: null, departmentId: null },
    session: { id: "sess-1" },
  })),
  sanitizeAuth: vi.fn(),
  deleteDbAuthFallbackCache: mocks.deleteDbAuthFallbackCache,
}))
vi.mock("@/lib/server/auth/redis-session", () => ({ updateSessionWorkspace: mocks.updateSessionWorkspace }))
vi.mock("@/lib/server/permissions", () => ({ hasResourceActionForAuth: vi.fn(async () => true) }))
vi.mock("@/lib/server/db", () => ({ prisma: mocks.prisma }))
vi.mock("@/lib/server/cache", () => ({ invalidateCache: vi.fn() }))
vi.mock("@/lib/server/audit-logger", () => ({ recordAuditLog: vi.fn() }))
vi.mock("@/lib/server/csrf", () => ({ validateCsrfToken: vi.fn(async () => ({ valid: true })) }))
vi.mock("@/lib/server/workspace-settings", () => ({
  getWorkspaceSettings: vi.fn(async () => ({})),
  updateWorkspaceSettings: vi.fn(async () => ({})),
}))

import { PATCH } from "@/app/api/settings/workspace/route"
import { invalidateCache } from "@/lib/server/cache"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { updateWorkspaceSettings } from "@/lib/server/workspace-settings"

const patch = (body: unknown) =>
  PATCH(new NextRequest("http://localhost/api/settings/workspace", { method: "PATCH", body: JSON.stringify(body) }))

describe("PATCH /api/settings/workspace", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.tx.workspace.update.mockResolvedValue({ id: "ws-1", name: "Yangi nom", createdAt: new Date("2026-01-01") })
  })

  it("renames the root unit of the org structure together with the workspace", async () => {
    const res = await patch({ name: " Yangi nom " })

    expect(res.status).toBe(200)
    expect(mocks.tx.orgUnit.updateMany).toHaveBeenCalledWith({
      where: { workspaceId: "ws-1", type: "ROOT" },
      data: { name: "Yangi nom" },
    })
    expect(mocks.tx.workspace.update).toHaveBeenCalledWith({ where: { id: "ws-1" }, data: { name: "Yangi nom" } })
    // Otherwise the sidebar reads the old name back right after saving
    expect(mocks.deleteDbAuthFallbackCache).toHaveBeenCalledWith("sess-1")
  })

  it("leaves the root unit alone when the name is not changed", async () => {
    expect((await patch({ autoAssignLeads: true })).status).toBe(200)
    expect(mocks.tx.orgUnit.updateMany).not.toHaveBeenCalled()
  })

  it("rebuilds the pipelines list, so a newly enabled module gets its pipeline at once", async () => {
    expect((await patch({ enabledModules: ["education"] })).status).toBe(200)
    expect(invalidateCache).toHaveBeenCalledWith("pipelines:ws-1")
  })

  it("accepts only an existing country code", async () => {
    const res = await patch({ country: "ZZ" })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toContain("Bunday mamlakat kodi yo'q")

    expect((await patch({ country: "uz" })).status).toBe(200)
    expect(updateWorkspaceSettings).toHaveBeenCalledWith("ws-1", { country: "UZ" })
    expect((await patch({ country: null })).status).toBe(200)
  })

  it("refuses a member without the right in Uzbek", async () => {
    vi.mocked(hasResourceActionForAuth).mockResolvedValueOnce(false)
    const res = await patch({ name: "x" })

    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({
      error: "Sizda sozlamalar bo'limini tahrirlash huquqi yo'q.",
      permission: "settings:edit",
    })
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled()
  })

  it("explains an empty name in Uzbek", async () => {
    const res = await patch({ name: "  " })

    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe("Ish maydoni nomini kiriting")
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled()
  })
})
