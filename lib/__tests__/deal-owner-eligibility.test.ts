import { beforeEach, describe, expect, it, vi } from "vitest"

const { memberFindUnique, customRoleFindFirst, permissionFindFirst, permissionFindMany } = vi.hoisted(() => ({
  memberFindUnique: vi.fn(),
  customRoleFindFirst: vi.fn(),
  permissionFindFirst: vi.fn(),
  permissionFindMany: vi.fn(),
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    workspaceMember: { findUnique: memberFindUnique },
    customRole: { findFirst: customRoleFindFirst },
    permission: { findFirst: permissionFindFirst, findMany: permissionFindMany },
  },
}))

describe("owner eligibility (permission based, not role name)", () => {
  beforeEach(() => {
    memberFindUnique.mockReset()
    customRoleFindFirst.mockReset()
    permissionFindFirst.mockReset()
  })

  it("admin har doim mas'ul bo'la oladi", async () => {
    memberFindUnique.mockResolvedValue({ role: "admin", customRoleId: null })
    const { canMemberOwnEntity } = await import("@/lib/server/services/deal/owner-eligibility")

    await expect(canMemberOwnEntity("ws", "u1", "deals")).resolves.toBe(true)
    expect(permissionFindFirst).not.toHaveBeenCalled()
  })

  it("istalgan nomdagi rol deals:edit bo'lsa bitim egasi bo'la oladi", async () => {
    memberFindUnique.mockResolvedValue({ role: "custom", customRoleId: "role-agent" })
    customRoleFindFirst.mockResolvedValue({ id: "role-agent" })
    permissionFindFirst.mockResolvedValue({ action: "edit" })
    const { canMemberOwnEntity } = await import("@/lib/server/services/deal/owner-eligibility")

    await expect(canMemberOwnEntity("ws", "u1", "deals")).resolves.toBe(true)
    expect(permissionFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ roleId: "role-agent", resource: "deals", allowed: true }),
      })
    )
  })

  it("ruxsati yo'q rol uchun OwnerNotEligibleError tashlaydi", async () => {
    memberFindUnique.mockResolvedValue({ role: "custom", customRoleId: "role-x", userId: "u1" })
    customRoleFindFirst.mockResolvedValue({ id: "role-x" })
    permissionFindFirst.mockResolvedValue(null)
    const { assertMemberCanOwnEntity } = await import("@/lib/server/services/deal/owner-eligibility")

    await expect(assertMemberCanOwnEntity("ws", "u1", "leads")).rejects.toMatchObject({
      name: "OwnerNotEligibleError",
    })
  })

  it("workspace a'zosi bo'lmasa 'Owner not in workspace'", async () => {
    memberFindUnique.mockResolvedValue(null)
    const { assertMemberCanOwnEntity } = await import("@/lib/server/services/deal/owner-eligibility")

    await expect(assertMemberCanOwnEntity("ws", "u1", "deals")).rejects.toThrow("Owner not in workspace")
  })

  it("tanlash ro'yxati filtri xuddi shu qoidaga amal qiladi", async () => {
    permissionFindMany.mockResolvedValue([{ roleId: "role-agent", role: { name: "Agent" } }])
    const { buildEligibleOwnerWhere } = await import("@/lib/server/services/deal/owner-eligibility")

    await expect(buildEligibleOwnerWhere("ws", "deals")).resolves.toEqual({
      OR: [{ role: "admin" }, { customRoleId: { in: ["role-agent"] } }],
    })
    expect(permissionFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { workspaceId: "ws", resource: "deals", action: { in: ["edit", "edit_all"] }, allowed: true },
      })
    )

    // Roli biriktirilmagan xodim standart "custom" roliga qaraydi
    permissionFindMany.mockResolvedValue([{ roleId: "role-default", role: { name: "custom" } }])
    await expect(buildEligibleOwnerWhere("ws", "deals")).resolves.toEqual({
      OR: [{ role: "admin" }, { customRoleId: { in: ["role-default"] } }, { customRoleId: null }],
    })
  })
})
