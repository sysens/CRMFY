import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => {
  const prisma = {
    user: { findUnique: vi.fn(), update: vi.fn(), delete: vi.fn(), deleteMany: vi.fn() },
    workspace: { findUnique: vi.fn(), delete: vi.fn(), deleteMany: vi.fn(), update: vi.fn() },
    workspaceMember: { groupBy: vi.fn(), deleteMany: vi.fn() },
    orgUnit: { updateMany: vi.fn() },
    utelExtensionMapping: { updateMany: vi.fn() },
    utelAccount: { updateMany: vi.fn() },
    onboardingToken: { deleteMany: vi.fn() },
    passwordResetToken: { deleteMany: vi.fn() },
    refreshToken: { deleteMany: vi.fn() },
    session: { deleteMany: vi.fn(), findMany: vi.fn() },
    $transaction: vi.fn(),
  }
  return {
    prisma,
    getAuth: vi.fn(),
    invalidateAllUserSessions: vi.fn(),
    deleteSession: vi.fn(),
    recordAuditLog: vi.fn(),
    bumpDashboardCacheVersion: vi.fn(),
  }
})

vi.mock("@/lib/server/db", () => ({ prisma: mocks.prisma }))
vi.mock("@/lib/server/auth", () => ({
  getAuth: mocks.getAuth,
  hashPassword: vi.fn(async () => "locked-hash"),
  invalidateAllUserSessions: mocks.invalidateAllUserSessions,
  deleteSession: mocks.deleteSession,
}))
vi.mock("@/lib/server/cache", () => ({ bumpDashboardCacheVersion: mocks.bumpDashboardCacheVersion }))
vi.mock("@/lib/server/csrf", () => ({ validateCsrfToken: vi.fn(async () => ({ valid: true })) }))
vi.mock("@/lib/server/audit-logger", () => ({
  AuditAction: { DELETE: "DELETE" },
  recordAuditLog: mocks.recordAuditLog,
}))
vi.mock("@/lib/server/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

const { prisma } = mocks

function deleteRequest(id: string, type: string | null) {
  const url = `http://localhost:3000/api/admin/workspaces/${id}${type ? `?type=${type}` : ""}`
  return new NextRequest(url, { method: "DELETE" })
}

describe("administrator DELETE /api/admin/workspaces/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getAuth.mockResolvedValue({ user: { id: "platform-admin", isAdmin: true } })
    prisma.$transaction.mockImplementation(async (operations: unknown[]) => operations)
    prisma.workspaceMember.groupBy.mockResolvedValue([])
    prisma.session.findMany.mockResolvedValue([])
    mocks.invalidateAllUserSessions.mockResolvedValue(undefined)
  })

  it("deactivates a user by removing memberships instead of hard-deleting the user or any workspace", async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: "user-2",
      email: "u@gmail.com",
      isAdmin: false,
      memberships: [{ id: "m-1", workspaceId: "ws-1", role: "custom" }],
    })

    const { DELETE } = await import("@/app/api/admin/workspaces/[id]/route")
    const response = await DELETE(deleteRequest("user-2", "user"), { params: Promise.resolve({ id: "user-2" }) })

    expect(response.status).toBe(200)
    expect(prisma.user.delete).not.toHaveBeenCalled()
    expect(prisma.user.deleteMany).not.toHaveBeenCalled()
    expect(prisma.workspace.delete).not.toHaveBeenCalled()
    expect(prisma.workspace.deleteMany).not.toHaveBeenCalled()
    expect(prisma.workspaceMember.deleteMany).toHaveBeenCalledWith({ where: { userId: "user-2" } })
    // Olib tashlangan foydalanuvchi hech bir bo'limda rahbar bo'lib qolmaydi
    expect(prisma.orgUnit.updateMany).toHaveBeenCalledWith({
      where: { managerUserId: "user-2" },
      data: { managerUserId: null },
    })
    // Uning extension'iga kelgan qo'ng'iroqlar ham unga tushmaydi
    expect(prisma.utelExtensionMapping.updateMany).toHaveBeenCalledWith({
      where: { userId: "user-2" },
      data: { userId: null, softphoneEnabled: false },
    })
    expect(prisma.utelAccount.updateMany).toHaveBeenCalledWith({
      where: { defaultOwnerUserId: "user-2" },
      data: { defaultOwnerUserId: null },
    })
    expect(prisma.user.update).toHaveBeenCalledWith({ where: { id: "user-2" }, data: { passwordHash: "locked-hash" } })
    expect(mocks.invalidateAllUserSessions).toHaveBeenCalledWith("user-2")
    expect(mocks.bumpDashboardCacheVersion.mock.calls).toEqual([["ws-1"]])
    expect(mocks.recordAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceId: "ws-1", action: "DELETE", entityType: "workspace_member", entityId: "m-1" })
    )
  })

  it("refuses to leave a workspace with members but no admin", async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: "user-2",
      email: "u@gmail.com",
      isAdmin: false,
      memberships: [{ id: "m-1", workspaceId: "ws-1", role: "admin" }],
    })
    prisma.workspaceMember.groupBy
      .mockResolvedValueOnce([{ workspaceId: "ws-1", _count: { _all: 3 } }])
      .mockResolvedValueOnce([])

    const { DELETE } = await import("@/app/api/admin/workspaces/[id]/route")
    const response = await DELETE(deleteRequest("user-2", "user"), { params: Promise.resolve({ id: "user-2" }) })

    expect(response.status).toBe(409)
    expect(prisma.workspaceMember.deleteMany).not.toHaveBeenCalled()
  })

  it("deletes a workspace only when explicitly requested and never deletes its users", async () => {
    prisma.workspace.findUnique.mockResolvedValue({ id: "ws-9", name: "Old", _count: { members: 2 } })
    prisma.session.findMany.mockResolvedValue([{ id: "sess-a" }])

    const { DELETE } = await import("@/app/api/admin/workspaces/[id]/route")
    const response = await DELETE(deleteRequest("ws-9", "workspace"), { params: Promise.resolve({ id: "ws-9" }) })

    expect(response.status).toBe(200)
    expect(prisma.workspace.delete).toHaveBeenCalledWith({ where: { id: "ws-9" } })
    expect(prisma.user.deleteMany).not.toHaveBeenCalled()
    expect(mocks.deleteSession).toHaveBeenCalledWith("sess-a")
  })

  it("requires an explicit type", async () => {
    const { DELETE } = await import("@/app/api/admin/workspaces/[id]/route")
    const response = await DELETE(deleteRequest("ws-9", null), { params: Promise.resolve({ id: "ws-9" }) })

    expect(response.status).toBe(400)
    expect(prisma.workspace.delete).not.toHaveBeenCalled()
  })
})
