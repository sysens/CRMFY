import { beforeEach, describe, expect, it, vi } from "vitest"

const tx = vi.hoisted(() => ({
  workspace: { findUniqueOrThrow: vi.fn(), updateMany: vi.fn() },
  orgUnit: {
    findFirst: vi.fn(),
    findFirstOrThrow: vi.fn(),
    count: vi.fn(),
    create: vi.fn(),
    createMany: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    delete: vi.fn(),
  },
  branch: { count: vi.fn(), findMany: vi.fn(), update: vi.fn(), updateMany: vi.fn(), delete: vi.fn() },
  department: {
    count: vi.fn(),
    findMany: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    delete: vi.fn(),
  },
  workspaceMember: { count: vi.fn(), findMany: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  pipeline: { count: vi.fn() },
}))

vi.mock("@/lib/server/db", () => ({
  prisma: { ...tx, $transaction: (callback: (client: typeof tx) => unknown) => callback(tx) },
}))

import { deleteOrgUnit, ensureCompatibilityBackfill, updateOrgUnit } from "@/lib/server/services/org-structure/org-structure.repository"

beforeEach(() => {
  vi.resetAllMocks()
  tx.workspace.findUniqueOrThrow.mockResolvedValue({ id: "ws-1", name: "Acme" })
  tx.orgUnit.findFirstOrThrow.mockResolvedValue({ id: "root_ws-1" })
  tx.orgUnit.count.mockResolvedValue(0)
  tx.branch.count.mockResolvedValue(0)
  tx.branch.findMany.mockResolvedValue([])
  tx.department.count.mockResolvedValue(0)
  tx.department.findMany.mockResolvedValue([])
  tx.workspaceMember.count.mockResolvedValue(0)
  tx.workspaceMember.findMany.mockResolvedValue([])
  tx.pipeline.count.mockResolvedValue(0)
  let nextId = 1
  tx.orgUnit.create.mockImplementation(async () => ({ id: `unit-${nextId++}` }))
})

describe("ensureCompatibilityBackfill", () => {
  it("seeds the default departments when the structure is created for the first time", async () => {
    tx.orgUnit.findFirst.mockResolvedValue(null)
    tx.orgUnit.createMany.mockResolvedValue({ count: 1 })

    await ensureCompatibilityBackfill("ws-1")

    expect(tx.department.create.mock.calls.map(([args]) => args.data.name)).toEqual(["Call Center", "Sotuv", "Hujjatlar"])
  })

  it("reads the root another request has just created instead of failing or seeding twice", async () => {
    tx.orgUnit.findFirst.mockResolvedValue(null)
    tx.orgUnit.createMany.mockResolvedValue({ count: 0 })
    tx.workspaceMember.findMany.mockResolvedValue([{ id: "member-1", branchId: null, departmentId: null }])

    await ensureCompatibilityBackfill("ws-1")

    expect(tx.orgUnit.createMany).toHaveBeenCalledWith(expect.objectContaining({ skipDuplicates: true }))
    expect(tx.department.create).not.toHaveBeenCalled()
    expect(tx.workspaceMember.update).toHaveBeenCalledWith({
      where: { id: "member-1" },
      data: { orgUnitId: "root_ws-1" },
    })
  })

  it("leaves a workspace without departments as it is", async () => {
    tx.orgUnit.count.mockResolvedValue(1)

    await ensureCompatibilityBackfill("ws-1")

    expect(tx.workspace.findUniqueOrThrow).not.toHaveBeenCalled()
    expect(tx.department.create).not.toHaveBeenCalled()
  })

  it("fills only the missing links and keeps the order, name and place the admin has set", async () => {
    tx.orgUnit.count.mockResolvedValue(1)
    tx.orgUnit.findFirst.mockResolvedValue({ id: "root_ws-1" })
    tx.department.count.mockResolvedValue(1)
    tx.branch.findMany.mockResolvedValue([{ id: "branch-1", name: "Chilonzor", orgUnitId: "org-branch" }])
    tx.department.findMany.mockResolvedValue([
      { id: "dept-1", branchId: null, name: "Sotuv", orgUnitId: "org-sales" },
      { id: "dept-2", branchId: "branch-1", name: "Yangi", orgUnitId: null },
    ])

    await ensureCompatibilityBackfill("ws-1")

    expect(tx.orgUnit.updateMany).not.toHaveBeenCalled()
    expect(tx.orgUnit.create).toHaveBeenCalledTimes(1)
    expect(tx.orgUnit.create.mock.calls[0][0].data).toMatchObject({ name: "Yangi", parentId: "org-branch" })
    expect(tx.workspaceMember.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { workspaceId: "ws-1", orgUnitId: null } })
    )
  })
})

describe("updateOrgUnit", () => {
  it("moves the members of a department to the branch the department was moved to", async () => {
    tx.orgUnit.findFirst.mockResolvedValue({ id: "org-1", type: "DEPARTMENT", branchCompat: [], departmentCompat: [] })

    await updateOrgUnit("ws-1", "org-1", { parentId: "org-branch-2", branchId: "branch-2" })
    expect(tx.workspaceMember.updateMany).toHaveBeenCalledWith({
      where: { workspaceId: "ws-1", OR: [{ orgUnitId: "org-1" }, { department: { orgUnitId: "org-1" } }] },
      data: { branchId: "branch-2" },
    })

    tx.workspaceMember.updateMany.mockClear()
    await updateOrgUnit("ws-1", "org-1", { name: "Yangi nom" })
    expect(tx.workspaceMember.updateMany).not.toHaveBeenCalled()
  })
})

describe("deleteOrgUnit", () => {
  beforeEach(() => {
    tx.orgUnit.findFirst.mockResolvedValue({
      type: "DEPARTMENT",
      branchCompat: [],
      departmentCompat: [{ id: "dept-1" }],
    })
  })

  it("refuses to delete a department that still has members or pipelines and says how many", async () => {
    tx.workspaceMember.count.mockResolvedValue(3)
    tx.pipeline.count.mockResolvedValue(1)
    await expect(deleteOrgUnit("ws-1", "org-1")).rejects.toThrow("3 ta xodim va 1 ta voronka")

    tx.workspaceMember.count.mockResolvedValue(0)
    await expect(deleteOrgUnit("ws-1", "org-1")).rejects.toThrow("Bu tuzilmada 1 ta voronka bor")

    expect(tx.workspaceMember.count).toHaveBeenCalledWith({
      where: { workspaceId: "ws-1", OR: [{ orgUnitId: "org-1" }, { departmentId: "dept-1" }] },
    })
    expect(tx.pipeline.count).toHaveBeenCalledWith({
      where: { workspaceId: "ws-1", deletedAt: null, OR: [{ orgUnitId: "org-1" }, { departmentId: "dept-1" }] },
    })
    expect(tx.orgUnit.delete).not.toHaveBeenCalled()
    expect(tx.department.delete).not.toHaveBeenCalled()
  })

  it("deletes an empty department", async () => {
    await expect(deleteOrgUnit("ws-1", "org-1")).resolves.toBe(true)
    expect(tx.department.delete).toHaveBeenCalledWith({ where: { id: "dept-1" } })
    expect(tx.orgUnit.delete).toHaveBeenCalledWith({ where: { id: "org-1" } })
  })
})
