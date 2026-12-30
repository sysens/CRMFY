import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  ensureWorkspaceDefaultRoles,
  evaluateMemberRemoval,
  evaluateMemberRoleChange,
  evaluateRoleEdit,
  ROLE_ACTIONS,
  ROLE_RESOURCES,
  type CustomRoleDbClient,
} from "@/lib/server/custom-roles-core"

type RoleRow = { id: string; workspaceId: string; name: string; description: string | null; isDefault: boolean }

function createDb(
  initialRoles: RoleRow[],
  adminPermissions: Array<{ resource: string; action: string; allowed: boolean }> = [],
  deletedRoleNames: string[] = []
) {
  const roles = [...initialRoles]
  const db = {
    customRole: {
      findFirst: vi.fn(async ({ where }: { where: { workspaceId: string; name: { equals: string } } }) => {
        return roles.find((role) => role.name.toLowerCase() === where.name.equals.toLowerCase()) ?? null
      }),
      create: vi.fn(async ({ data }: { data: Omit<RoleRow, "id"> }) => {
        const role = { id: `role-${roles.length + 1}`, ...data }
        roles.push(role)
        return role
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Partial<RoleRow> }) => {
        const role = roles.find((entry) => entry.id === where.id)!
        Object.assign(role, data)
        return role
      }),
      updateMany: vi.fn(async () => ({ count: 0 })),
    },
    permission: {
      findMany: vi.fn(async () => adminPermissions),
      createMany: vi.fn(async ({ data }: { data: unknown[] }) => ({ count: data.length })),
      updateMany: vi.fn(async () => ({ count: 0 })),
      deleteMany: vi.fn(async () => ({ count: 0 })),
      upsert: vi.fn(),
    },
    auditLog: {
      findFirst: vi.fn(
        async ({ where }: { where: { payload: { equals: string } } }): Promise<{ id: string } | null> =>
          deletedRoleNames.includes(where.payload.equals) ? { id: "audit-1" } : null
      ),
    },
  }
  return { db, roles }
}

const allAdminPermissions = ROLE_RESOURCES.flatMap((resource) =>
  ROLE_ACTIONS.map((action) => ({ resource, action, allowed: true }))
)

describe("custom role policies", () => {
  it("blocks self role changes, even for admins", () => {
    expect(
      evaluateMemberRoleChange({ actorIsWorkspaceAdmin: true, isSelf: true, currentRoleIsAdmin: true, nextRoleIsAdmin: false })
    ).toMatchObject({ allowed: false, status: 403 })
    expect(
      evaluateMemberRoleChange({ actorIsWorkspaceAdmin: false, isSelf: true, currentRoleIsAdmin: false, nextRoleIsAdmin: true })
    ).toMatchObject({ allowed: false, status: 403 })
  })

  it("only workspace admins may grant or revoke the admin role", () => {
    expect(
      evaluateMemberRoleChange({ actorIsWorkspaceAdmin: false, isSelf: false, currentRoleIsAdmin: false, nextRoleIsAdmin: true })
    ).toMatchObject({ allowed: false, status: 403 })
    expect(
      evaluateMemberRoleChange({ actorIsWorkspaceAdmin: false, isSelf: false, currentRoleIsAdmin: true, nextRoleIsAdmin: false })
    ).toMatchObject({ allowed: false, status: 403 })
    expect(
      evaluateMemberRoleChange({ actorIsWorkspaceAdmin: true, isSelf: false, currentRoleIsAdmin: false, nextRoleIsAdmin: true })
    ).toEqual({ allowed: true })
    expect(
      evaluateMemberRoleChange({ actorIsWorkspaceAdmin: false, isSelf: false, currentRoleIsAdmin: false, nextRoleIsAdmin: false })
    ).toEqual({ allowed: true })
  })

  it("prevents non-admins from removing admins and anyone from removing themselves", () => {
    expect(evaluateMemberRemoval({ actorIsWorkspaceAdmin: false, isSelf: false, targetIsAdmin: true })).toMatchObject({ allowed: false })
    expect(evaluateMemberRemoval({ actorIsWorkspaceAdmin: true, isSelf: false, targetIsAdmin: true })).toEqual({ allowed: true })
    expect(evaluateMemberRemoval({ actorIsWorkspaceAdmin: false, isSelf: false, targetIsAdmin: false })).toEqual({ allowed: true })
    expect(evaluateMemberRemoval({ actorIsWorkspaceAdmin: true, isSelf: true, targetIsAdmin: true })).toMatchObject({ allowed: false, status: 403 })
  })

  it("locks the admin role and the caller's own role", () => {
    expect(
      evaluateRoleEdit({ roleId: "r-admin", roleName: "Admin", actorIsWorkspaceAdmin: true, actorEffectiveRoleId: "r-admin" })
    ).toMatchObject({ allowed: false, status: 400 })
    expect(
      evaluateRoleEdit({ roleId: "r-custom", roleName: "custom", actorIsWorkspaceAdmin: true, actorEffectiveRoleId: null })
    ).toMatchObject({ allowed: false, status: 400 })
    expect(
      evaluateRoleEdit({ roleId: "r-manager", roleName: "Menejer", actorIsWorkspaceAdmin: false, actorEffectiveRoleId: "r-manager" })
    ).toMatchObject({ allowed: false, status: 403 })
    expect(
      evaluateRoleEdit({ roleId: "r-seller", roleName: "Sotuvchi", actorIsWorkspaceAdmin: false, actorEffectiveRoleId: "r-manager" })
    ).toEqual({ allowed: true })
    expect(
      evaluateRoleEdit({ roleId: "r-seller", roleName: "Sotuvchi", actorIsWorkspaceAdmin: true, actorEffectiveRoleId: "r-admin" })
    ).toEqual({ allowed: true })
  })
})

describe("ensureWorkspaceDefaultRoles", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("never overwrites existing preset roles or their permissions", async () => {
    const { db } = createDb(
      [
        { id: "admin", workspaceId: "ws-1", name: "Admin", description: "Tizim administratori: barcha modullar va ruxsatlarni boshqaradi.", isDefault: true },
        { id: "op", workspaceId: "ws-1", name: "Operator", description: "Admin edited", isDefault: false },
        { id: "seller", workspaceId: "ws-1", name: "Sotuvchi", description: null, isDefault: false },
        { id: "doc", workspaceId: "ws-1", name: "Hujjatchi", description: null, isDefault: false },
        { id: "mgr", workspaceId: "ws-1", name: "Menejer", description: null, isDefault: false },
      ],
      allAdminPermissions
    )

    await ensureWorkspaceDefaultRoles("ws-1", db as unknown as CustomRoleDbClient)

    expect(db.customRole.create).not.toHaveBeenCalled()
    expect(db.customRole.update).not.toHaveBeenCalled()
    expect(db.permission.deleteMany).not.toHaveBeenCalled()
    expect(db.permission.upsert).not.toHaveBeenCalled()
    expect(db.permission.createMany).not.toHaveBeenCalled()
    expect(db.permission.updateMany).not.toHaveBeenCalled()
  })

  it("seeds missing presets once with createMany and skips education presets when the module is disabled", async () => {
    const { db, roles } = createDb(
      [{ id: "admin", workspaceId: "ws-1", name: "Admin", description: "Tizim administratori: barcha modullar va ruxsatlarni boshqaradi.", isDefault: true }],
      allAdminPermissions
    )

    await ensureWorkspaceDefaultRoles("ws-1", db as unknown as CustomRoleDbClient, {
      enabledModules: new Set(),
    })

    const createdNames = roles.map((role) => role.name)
    expect(createdNames).toEqual(expect.arrayContaining(["Operator", "Sotuvchi", "Menejer"]))
    expect(createdNames).not.toContain("Hujjatchi")
    expect(db.permission.createMany).toHaveBeenCalledTimes(3)
    for (const call of db.permission.createMany.mock.calls) {
      expect(call[0]).toMatchObject({ skipDuplicates: true })
    }
    expect(db.permission.upsert).not.toHaveBeenCalled()
  })

  it("does not bring back a preset role the admin deleted", async () => {
    const { db, roles } = createDb(
      [{ id: "admin", workspaceId: "ws-1", name: "Admin", description: "Tizim administratori: barcha modullar va ruxsatlarni boshqaradi.", isDefault: true }],
      allAdminPermissions,
      ["Operator"]
    )

    await ensureWorkspaceDefaultRoles("ws-1", db as unknown as CustomRoleDbClient)

    expect(roles.map((role) => role.name)).toEqual(["Admin", "Sotuvchi", "Hujjatchi", "Menejer"])
    expect(db.auditLog.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ workspaceId: "ws-1", entityType: "custom_role", action: "DELETE" }),
      })
    )
  })

  it("seeds the Hujjatchi preset when the education module is enabled", async () => {
    const { db, roles } = createDb(
      [{ id: "admin", workspaceId: "ws-1", name: "Admin", description: "Tizim administratori: barcha modullar va ruxsatlarni boshqaradi.", isDefault: true }],
      allAdminPermissions
    )

    await ensureWorkspaceDefaultRoles("ws-1", db as unknown as CustomRoleDbClient, {
      enabledModules: new Set(["education"]),
    })

    expect(roles.map((role) => role.name)).toContain("Hujjatchi")
  })

  it("only repairs missing or denied admin permissions", async () => {
    const partialAdminPermissions = allAdminPermissions
      .slice(2)
      .map((entry, index) => (index === 0 ? { ...entry, allowed: false } : entry))
    const { db } = createDb(
      [
        { id: "admin", workspaceId: "ws-1", name: "Admin", description: "Tizim administratori: barcha modullar va ruxsatlarni boshqaradi.", isDefault: true },
        { id: "op", workspaceId: "ws-1", name: "Operator", description: null, isDefault: false },
        { id: "seller", workspaceId: "ws-1", name: "Sotuvchi", description: null, isDefault: false },
        { id: "doc", workspaceId: "ws-1", name: "Hujjatchi", description: null, isDefault: false },
        { id: "mgr", workspaceId: "ws-1", name: "Menejer", description: null, isDefault: false },
      ],
      partialAdminPermissions
    )

    await ensureWorkspaceDefaultRoles("ws-1", db as unknown as CustomRoleDbClient)

    expect(db.permission.createMany).toHaveBeenCalledTimes(1)
    expect((db.permission.createMany.mock.calls[0][0] as { data: unknown[] }).data).toHaveLength(2)
    expect(db.permission.updateMany).toHaveBeenCalledTimes(1)
  })
})
