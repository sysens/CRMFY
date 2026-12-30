import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  restoreTrashItems: vi.fn(),
  createAuditLog: vi.fn(),
  invalidateCache: vi.fn(),
  bumpDashboardCacheVersion: vi.fn(),
  invalidateEntityCache: vi.fn(),
  invalidateDealCaches: vi.fn(),
}))

vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (handler: (req: NextRequest, auth: unknown) => Promise<Response>) => (req: NextRequest) =>
    handler(req, {
      user: { id: "user-1", isAdmin: false },
      workspace: { id: "ws-1" },
      member: { role: "admin" },
      membership: { role: "admin" },
    }),
}))
vi.mock("@/lib/server/db", () => ({
  prisma: { $transaction: (run: (tx: unknown) => Promise<unknown>) => run({}) },
}))
vi.mock("@/lib/server/trash", () => ({
  isValidTrashType: () => true,
  restoreTrashItems: mocks.restoreTrashItems,
  TrashRestoreBlockedError: class extends Error {},
}))
vi.mock("@/lib/server/audit-logger", () => ({
  AuditAction: { RESTORE: "RESTORE" },
  createAuditLog: mocks.createAuditLog,
}))
vi.mock("@/lib/server/cache", () => ({
  invalidateCache: mocks.invalidateCache,
  bumpDashboardCacheVersion: mocks.bumpDashboardCacheVersion,
}))
vi.mock("@/lib/server/db/cache", () => ({ invalidateEntityCache: mocks.invalidateEntityCache }))
vi.mock("@/lib/server/services/deal/deal.service", () => ({ invalidateDealCaches: mocks.invalidateDealCaches }))

async function restore(type: string, itemIds: string[]) {
  const { POST } = await import("@/app/api/admin/trash/restore/route")
  const req = new NextRequest("http://localhost:3000/api/admin/trash/restore", {
    method: "POST",
    body: JSON.stringify({ type, itemIds }),
  })
  const response = await POST(req)
  return { req, status: response.status, body: await response.json() }
}

describe("POST /api/admin/trash/restore", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("writes no audit row and clears no cache when nothing was restored", async () => {
    mocks.restoreTrashItems.mockResolvedValue({ count: 0 })

    const { status, body } = await restore("contact", ["contact-1"])

    expect(status).toBe(200)
    expect(body.count).toBe(0)
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
    expect(mocks.invalidateEntityCache).not.toHaveBeenCalled()
    expect(mocks.bumpDashboardCacheVersion).not.toHaveBeenCalled()
  })

  it("audits the restored item with its id and the request", async () => {
    mocks.restoreTrashItems.mockResolvedValue({ count: 1 })

    const { req } = await restore("contact", ["contact-1"])

    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "RESTORE",
        entityType: "contact",
        entityId: "contact-1",
        req,
        payload: { requestedIds: ["contact-1"], type: "contact", count: 1 },
      }),
      expect.objectContaining({ strict: true })
    )
  })

  it("clears the caches of the restored type", async () => {
    mocks.restoreTrashItems.mockResolvedValue({ count: 1 })

    await restore("contact", ["contact-1"])
    expect(mocks.invalidateEntityCache).toHaveBeenCalledWith("contacts", "ws-1")

    await restore("deal", ["deal-1"])
    expect(mocks.invalidateDealCaches).toHaveBeenCalledWith("ws-1", ["deal-1"])

    await restore("stage", ["stage-1"])
    expect(mocks.invalidateCache).toHaveBeenCalledWith("pipelines:ws-1")

    expect(mocks.bumpDashboardCacheVersion).toHaveBeenCalledTimes(3)
  })
})
