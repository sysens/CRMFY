import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest, NextResponse } from "next/server"

const mockAuth = {
  user: { id: "user-1", email: "manager@gmail.com", name: "Manager", isAdmin: false },
  workspace: { id: "ws-1", name: "Acme", hasBranches: false, autoAssignLeads: false, structureMode: "FLAT" },
  member: { role: "custom", workspaceId: "ws-1", userId: "user-1", branchId: null, departmentId: null, orgUnitId: null, customRoleId: "role-manager" },
  membership: { role: "custom", workspaceId: "ws-1", userId: "user-1", branchId: null, departmentId: null, orgUnitId: null, customRoleId: "role-manager" },
  session: { id: "sess-1", userId: "user-1", workspaceId: "ws-1", ipAddress: "127.0.0.1", userAgent: "vitest", expiresAt: new Date("2027-01-01") },
  db: {},
}

const mocks = vi.hoisted(() => {
  const prisma = {
    workspaceMember: { findUnique: vi.fn(), count: vi.fn() },
    customRole: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
      findUnique: vi.fn(),
    },
    permission: { deleteMany: vi.fn(), createMany: vi.fn() },
    orgUnit: { findMany: vi.fn() },
    $transaction: vi.fn(),
  }
  return {
    prisma,
    hasResourceActionForAuth: vi.fn(),
    ensureWorkspaceDefaultRoles: vi.fn(),
    ensureCustomRole: vi.fn(),
    findCustomRoleByName: vi.fn(),
    recordAuditLog: vi.fn(),
  }
})

vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (handler: (req: NextRequest, auth: unknown, params: Record<string, never>) => Promise<NextResponse>) =>
    (req: NextRequest) => handler(req, mockAuth, {}),
}))

vi.mock("@/lib/server/db", () => ({ prisma: mocks.prisma }))

vi.mock("@/lib/server/custom-roles", async () => {
  const core = await vi.importActual<typeof import("@/lib/server/custom-roles-core")>("@/lib/server/custom-roles-core")
  return {
    ROLE_ACTIONS: core.ROLE_ACTIONS,
    ROLE_RESOURCES: core.ROLE_RESOURCES,
    evaluateRoleEdit: core.evaluateRoleEdit,
    isAdminRoleName: core.isAdminRoleName,
    isLegacyReservedRoleName: core.isLegacyReservedRoleName,
    ensureWorkspaceDefaultRoles: mocks.ensureWorkspaceDefaultRoles,
    ensureCustomRole: mocks.ensureCustomRole,
    findCustomRoleByName: mocks.findCustomRoleByName,
  }
})

vi.mock("@/lib/server/audit-logger", () => ({
  AuditAction: { CREATE: "CREATE", UPDATE: "UPDATE", DELETE: "DELETE" },
  recordAuditLog: mocks.recordAuditLog,
}))

vi.mock("@/lib/server/permissions", () => ({
  hasResourceActionForAuth: mocks.hasResourceActionForAuth,
}))

vi.mock("@/lib/server/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

const { prisma } = mocks

function request(method: string, url: string, body?: unknown) {
  return new NextRequest(url, {
    method,
    headers: { "content-type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
}

function setActor(role: "admin" | "custom", customRoleId: string | null) {
  prisma.workspaceMember.findUnique.mockResolvedValue({ role, customRoleId })
}

describe("roles route — RBAC hardening", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    prisma.$transaction.mockImplementation(async (fn: (tx: typeof prisma) => unknown) => fn(prisma))
    mocks.hasResourceActionForAuth.mockResolvedValue(true)
    mocks.ensureWorkspaceDefaultRoles.mockResolvedValue([])
    prisma.orgUnit.findMany.mockResolvedValue([])
    prisma.permission.deleteMany.mockResolvedValue({ count: 0 })
    prisma.permission.createMany.mockResolvedValue({ count: 0 })
    setActor("custom", "role-manager")
  })

  it("GET has no destructive side effects and flags locked roles", async () => {
    prisma.customRole.findMany.mockResolvedValue([
      { id: "role-admin", workspaceId: "ws-1", name: "Admin", description: null, isDefault: true, createdAt: new Date(), updatedAt: new Date() },
      { id: "role-manager", workspaceId: "ws-1", name: "Menejer", description: null, isDefault: false, createdAt: new Date(), updatedAt: new Date() },
      { id: "role-seller", workspaceId: "ws-1", name: "Sotuvchi", description: null, isDefault: false, createdAt: new Date(), updatedAt: new Date() },
    ])

    const { GET } = await import("@/app/api/roles/route")
    const response = await GET(request("GET", "http://localhost:3000/api/roles?includePermissions=true"))
    const data = await response.json()

    expect(response.status).toBe(200)
    expect(prisma.customRole.deleteMany).not.toHaveBeenCalled()
    expect(prisma.customRole.delete).not.toHaveBeenCalled()
    const byId = Object.fromEntries(data.roles.map((role: { id: string }) => [role.id, role]))
    expect(byId["role-admin"]).toMatchObject({ isSystem: true, isLocked: true })
    expect(byId["role-manager"]).toMatchObject({ isCurrentUserRole: true, isLocked: true })
    expect(byId["role-seller"]).toMatchObject({ isSystem: false, isLocked: false })
  })

  it("rejects edits to the admin role permissions", async () => {
    setActor("admin", "role-admin")
    prisma.customRole.findFirst.mockResolvedValue({ id: "role-admin", workspaceId: "ws-1", name: "Admin" })

    const { PATCH } = await import("@/app/api/roles/route")
    const response = await PATCH(
      request("PATCH", "http://localhost:3000/api/roles?id=role-admin&action=permissions", {
        permissions: [{ resource: "settings", action: "edit", allowed: false }],
      })
    )

    expect(response.status).toBe(400)
    expect(prisma.permission.deleteMany).not.toHaveBeenCalled()
  })

  it("forbids a non-admin from editing their own role", async () => {
    prisma.customRole.findFirst.mockResolvedValue({ id: "role-manager", workspaceId: "ws-1", name: "Menejer" })

    const { PATCH } = await import("@/app/api/roles/route")
    const response = await PATCH(
      request("PATCH", "http://localhost:3000/api/roles?id=role-manager&action=permissions", {
        permissions: [{ resource: "settings", action: "edit", allowed: true }],
      })
    )

    expect(response.status).toBe(403)
    expect(prisma.permission.deleteMany).not.toHaveBeenCalled()
  })

  it("rejects unknown resource/action values", async () => {
    prisma.customRole.findFirst.mockResolvedValue({ id: "role-seller", workspaceId: "ws-1", name: "Sotuvchi" })

    const { PATCH } = await import("@/app/api/roles/route")
    const response = await PATCH(
      request("PATCH", "http://localhost:3000/api/roles?id=role-seller&action=permissions", {
        permissions: [{ resource: "superpowers", action: "everything", allowed: true }],
      })
    )

    expect(response.status).toBe(400)
    expect(prisma.permission.createMany).not.toHaveBeenCalled()
  })

  it("updates another role's permissions with validated, de-duplicated entries", async () => {
    prisma.customRole.findFirst.mockResolvedValue({ id: "role-seller", workspaceId: "ws-1", name: "Sotuvchi" })

    const { PATCH } = await import("@/app/api/roles/route")
    const response = await PATCH(
      request("PATCH", "http://localhost:3000/api/roles?id=role-seller&action=permissions", {
        permissions: [
          { resource: "deals", action: "view", allowed: true },
          { resource: "deals", action: "view", allowed: false },
        ],
      })
    )

    expect(response.status).toBe(200)
    expect(prisma.permission.createMany).toHaveBeenCalledWith({
      data: [{ workspaceId: "ws-1", roleId: "role-seller", resource: "deals", action: "view", allowed: false }],
    })
  })

  it("prevents deleting the admin role", async () => {
    setActor("admin", "role-admin")
    prisma.customRole.findFirst.mockResolvedValue({ id: "role-admin", workspaceId: "ws-1", name: "Admin" })

    const { DELETE } = await import("@/app/api/roles/route")
    const response = await DELETE(request("DELETE", "http://localhost:3000/api/roles?id=role-admin"))

    expect(response.status).toBe(400)
    expect(prisma.customRole.delete).not.toHaveBeenCalled()
  })
})
