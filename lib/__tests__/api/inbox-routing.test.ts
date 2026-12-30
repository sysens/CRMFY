import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  workspaceFindUnique: vi.fn(),
  workspaceUpdate: vi.fn(),
  leadUpdateMany: vi.fn(),
  roleFindFirst: vi.fn(),
  executeRawUnsafe: vi.fn(async () => 3),
  bumpDashboardCacheVersion: vi.fn(),
  createAuditLog: vi.fn(),
}))

vi.mock("@/lib/server/audit-logger", () => ({
  AuditAction: { UPDATE: "UPDATE" },
  createAuditLog: mocks.createAuditLog,
}))
vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (handler: (req: NextRequest, auth: unknown) => Promise<Response>) => (req: NextRequest) =>
    handler(req, { user: { id: "user-1" }, workspace: { id: "ws-1" }, membership: { role: "admin" } }),
}))
vi.mock("@/lib/server/db", () => ({
  prisma: {
    $transaction: vi.fn(async (handler: (tx: unknown) => Promise<unknown>) =>
      handler({
        workspace: { findUnique: mocks.workspaceFindUnique, update: mocks.workspaceUpdate },
        lead: { updateMany: mocks.leadUpdateMany },
      })
    ),
    customRole: { findFirst: mocks.roleFindFirst },
    $executeRawUnsafe: mocks.executeRawUnsafe,
  },
}))
vi.mock("@/lib/server/cache", () => ({ bumpDashboardCacheVersion: mocks.bumpDashboardCacheVersion }))
vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { PATCH } from "@/app/api/settings/inbox-routing/route"

const patchRoute = PATCH as unknown as (req: NextRequest) => Promise<Response>

function patch(mode: string, extra: Record<string, unknown> = {}) {
  return patchRoute(
    new NextRequest("http://localhost/api/settings/inbox-routing", {
      method: "PATCH",
      body: JSON.stringify({ mode, backfillAssignedUsers: false, ...extra }),
    })
  )
}

describe("PATCH /api/settings/inbox-routing", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.workspaceUpdate.mockImplementation(async ({ data }: { data: { inboxRoutingMode: string } }) => ({
      id: "ws-1",
      inboxRoutingMode: data.inboxRoutingMode,
      leadDistributionRoleName: "Operator",
      leadDistributionRequireOnline: true,
    }))
    mocks.leadUpdateMany.mockResolvedValue({ count: 5 })
    mocks.workspaceFindUnique.mockResolvedValue({ inboxRoutingMode: "per_user" })
  })

  it("per_user rejimiga o'tganda saralanmagan lidlar ko'rinadigan 'Yangi lid' bosqichiga o'tadi", async () => {
    const response = await patch("per_user")

    expect(response.status).toBe(200)
    expect(mocks.leadUpdateMany).toHaveBeenCalledWith({
      where: {
        workspaceId: "ws-1",
        deletedAt: null,
        status: { in: expect.arrayContaining(["UNASSIGNED", "__lead_stage__:ws-1:UNASSIGNED"]) },
      },
      data: { status: "NEW", statusChangedAt: expect.any(Date) },
    })
    // Savatchadagi lidlar ham ko'chadi (keyin tiklansa ko'rinsin), lekin songa kirmaydi
    expect(mocks.leadUpdateMany.mock.calls[1]?.[0].where).not.toHaveProperty("deletedAt")
    expect(JSON.stringify(await response.json())).toContain('"movedLeadsCount":5')
    expect(mocks.bumpDashboardCacheVersion).toHaveBeenCalledWith("ws-1")
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "UPDATE",
        entityType: "lead",
        userId: "user-1",
        payload: expect.objectContaining({ status: "NEW", count: 5 }),
      })
    )
  })

  it("centralized rejimida lidlarga tegmaydi", async () => {
    await patch("centralized")
    expect(mocks.leadUpdateMany).not.toHaveBeenCalled()
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })

  it("suhbatlarni egalariga faqat rejim centralized'ga almashganda biriktiradi", async () => {
    await patch("centralized", { backfillAssignedUsers: true })
    expect(mocks.executeRawUnsafe).toHaveBeenCalledTimes(1)

    mocks.executeRawUnsafe.mockClear()
    mocks.workspaceFindUnique.mockResolvedValue({ inboxRoutingMode: "centralized" })
    expect((await patch("centralized", { backfillAssignedUsers: true })).status).toBe(200)
    expect(mocks.executeRawUnsafe).not.toHaveBeenCalled()
  })

  it("mavjud bo'lmagan rolga taqsimlashni saqlamaydi", async () => {
    const distribution = { roleName: "Operatorlar", requireOnline: true }
    mocks.roleFindFirst.mockResolvedValue(null)
    expect((await patch("centralized", { distribution })).status).toBe(400)
    expect(mocks.workspaceUpdate).not.toHaveBeenCalled()

    mocks.roleFindFirst.mockResolvedValue({ id: "role-1" })
    expect((await patch("centralized", { distribution })).status).toBe(200)
    expect(mocks.roleFindFirst).toHaveBeenLastCalledWith({
      where: { workspaceId: "ws-1", name: { equals: "Operatorlar", mode: "insensitive" } },
      select: { id: true },
    })
  })
})
