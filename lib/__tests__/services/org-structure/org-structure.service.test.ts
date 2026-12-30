import { beforeEach, describe, expect, it, vi } from "vitest"

import type {
  OrgStructureMemberRecord,
  OrgUnitCreateInput,
  OrgUnitRecord,
  OrgUnitUpdateInput,
} from "@/lib/server/services/org-structure"

const ensureCompatibilityBackfill = vi.fn()
const getOrgStructureWorkspace = vi.fn()
const listOrgUnits = vi.fn()
const listOrgStructureMembers = vi.fn()
const findOrgUnitById = vi.fn()
const createOrgUnit = vi.fn()
const updateOrgUnit = vi.fn()
const deleteOrgUnit = vi.fn()
const assignOrgUnitManager = vi.fn()
const resolveOrgUnitIdForMembership = vi.fn()

vi.mock("@/lib/server/services/org-structure/org-structure.repository", () => ({
  ensureCompatibilityBackfill,
  getOrgStructureWorkspace,
  listOrgUnits,
  listOrgStructureMembers,
  findOrgUnitById,
  createOrgUnit,
  updateOrgUnit,
  deleteOrgUnit,
  assignOrgUnitManager,
  resolveOrgUnitIdForMembership,
}))

const invalidateCache = vi.fn()
const bumpDashboardCacheVersion = vi.fn()
vi.mock("@/lib/server/cache", () => ({ bumpDashboardCacheVersion, invalidateCache }))

function createUnit(overrides: Partial<OrgUnitRecord>): OrgUnitRecord {
  const now = new Date("2026-04-22T09:00:00.000Z")
  return {
    id: overrides.id ?? "unit-1",
    workspaceId: overrides.workspaceId ?? "ws-1",
    parentId: overrides.parentId ?? null,
    type: overrides.type ?? "BRANCH",
    name: overrides.name ?? "Node",
    managerUserId: overrides.managerUserId ?? null,
    sortOrder: overrides.sortOrder ?? 0,
    isActive: overrides.isActive ?? true,
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
    manager: overrides.manager ?? null,
    address: overrides.address ?? null,
    compatibility: overrides.compatibility ?? {
      branchId: null,
      departmentId: null,
    },
  }
}

function createMember(overrides: Partial<OrgStructureMemberRecord>): OrgStructureMemberRecord {
  return {
    id: overrides.id ?? "member-1",
    workspaceId: overrides.workspaceId ?? "ws-1",
    userId: overrides.userId ?? "user-1",
    role: overrides.role ?? "admin",
    branchId: overrides.branchId ?? null,
    departmentId: overrides.departmentId ?? null,
    orgUnitId: overrides.orgUnitId ?? null,
    user: overrides.user ?? {
      id: overrides.userId ?? "user-1",
      name: "Manager",
      email: "manager@example.com",
      avatarUrl: null,
    },
  }
}

describe("OrgStructureService", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    ensureCompatibilityBackfill.mockResolvedValue(undefined)
    getOrgStructureWorkspace.mockResolvedValue({
      id: "ws-1",
      name: "Workspace",
      hasBranches: false,
      structureMode: "FLAT",
    })
    listOrgUnits.mockResolvedValue([])
    listOrgStructureMembers.mockResolvedValue([])
    findOrgUnitById.mockResolvedValue(null)
    createOrgUnit.mockResolvedValue(createUnit({ id: "created-unit" }))
    updateOrgUnit.mockResolvedValue(createUnit({ id: "updated-unit" }))
    deleteOrgUnit.mockResolvedValue(true)
    assignOrgUnitManager.mockResolvedValue(createUnit({ id: "unit-1", managerUserId: "user-1" }))
    resolveOrgUnitIdForMembership.mockResolvedValue(null)
  })

  it("maps department creation to its branch org unit parent", async () => {
    const branchUnit = createUnit({
      id: "org-branch",
      type: "BRANCH",
      compatibility: { branchId: "branch-1", departmentId: null },
    })
    listOrgUnits.mockResolvedValue([branchUnit])
    listOrgStructureMembers.mockResolvedValue([createMember({ userId: "user-9" })])

    const { orgStructureService } = await import("@/lib/server/services/org-structure")

    const input: OrgUnitCreateInput = {
      workspaceId: "ws-1",
      type: "DEPARTMENT",
      name: "Sales",
      branchId: "branch-1",
      managerUserId: "user-9",
    }

    await orgStructureService.create(input)

    expect(createOrgUnit).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: "ws-1",
        type: "DEPARTMENT",
        branchId: "branch-1",
        parentId: "org-branch",
      })
    )
  })

  it("rebuilds the pipelines list and the dashboard after a unit is created, renamed or deleted", async () => {
    listOrgUnits.mockResolvedValue([createUnit({ id: "team-org", type: "TEAM", name: "Eski" })])
    const { orgStructureService } = await import("@/lib/server/services/org-structure")

    await orgStructureService.create({ workspaceId: "ws-1", type: "TEAM", name: "Sotuv" })
    await orgStructureService.update("ws-1", "team-org", { name: "Yangi" })
    await orgStructureService.delete("ws-1", "team-org")

    expect(invalidateCache.mock.calls).toEqual([["pipelines:ws-1"], ["pipelines:ws-1"], ["pipelines:ws-1"]])
    expect(bumpDashboardCacheVersion.mock.calls).toEqual([["ws-1"], ["ws-1"], ["ws-1"]])
  })

  it("rejects a name already used in the same place, but keeps old duplicates editable", async () => {
    const root = createUnit({ id: "root", type: "ROOT", name: "Acme" })
    const branch = createUnit({
      id: "branch-org",
      parentId: "root",
      name: "Chilonzor",
      compatibility: { branchId: "branch-1", departmentId: null },
    })
    const sales = createUnit({ id: "sales", type: "DEPARTMENT", parentId: "root", name: "Sotuv" })
    const salesCopy = createUnit({ id: "sales-copy", type: "DEPARTMENT", parentId: "root", name: "Sotuv" })
    const docs = createUnit({ id: "docs", type: "DEPARTMENT", parentId: "root", name: "Hujjatlar" })
    listOrgUnits.mockResolvedValue([root, branch, sales, salesCopy, docs])

    const { orgStructureService } = await import("@/lib/server/services/org-structure")
    const taken = "allaqachon bor"

    await expect(
      orgStructureService.create({ workspaceId: "ws-1", type: "DEPARTMENT", name: " sotuv " })
    ).rejects.toThrow(taken)
    await expect(orgStructureService.update("ws-1", "docs", { name: "SOTUV" })).rejects.toThrow(taken)
    expect(createOrgUnit).not.toHaveBeenCalled()
    expect(updateOrgUnit).not.toHaveBeenCalled()

    await orgStructureService.create({ workspaceId: "ws-1", type: "DEPARTMENT", name: "Sotuv", branchId: "branch-1" })
    await orgStructureService.update("ws-1", "sales-copy", { name: "Sotuv", sortOrder: 5 })
    expect(createOrgUnit).toHaveBeenCalledTimes(1)
    expect(updateOrgUnit).toHaveBeenCalledTimes(1)
  })

  it("resolves manager through parent chain", async () => {
    const branch = createUnit({
      id: "branch-org",
      type: "BRANCH",
      managerUserId: "manager-1",
    })
    const department = createUnit({
      id: "department-org",
      type: "DEPARTMENT",
      parentId: branch.id,
      compatibility: { branchId: "branch-1", departmentId: "dept-1" },
    })
    const team = createUnit({
      id: "team-org",
      type: "TEAM",
      parentId: department.id,
    })

    listOrgUnits.mockResolvedValue([branch, department, team])

    const { orgStructureService } = await import("@/lib/server/services/org-structure")
    const managerUserId = await orgStructureService.resolveManagerUserId("ws-1", team.id)

    expect(managerUserId).toBe("manager-1")
  })

  it("rejects moving a node into its own descendant", async () => {
    const branch = createUnit({
      id: "branch-org",
      type: "BRANCH",
    })
    const department = createUnit({
      id: "department-org",
      type: "DEPARTMENT",
      parentId: branch.id,
      compatibility: { branchId: "branch-1", departmentId: "dept-1" },
    })
    const team = createUnit({
      id: "team-org",
      type: "TEAM",
      parentId: department.id,
    })

    listOrgUnits.mockResolvedValue([branch, department, team])

    const { orgStructureService } = await import("@/lib/server/services/org-structure")
    const input: OrgUnitUpdateInput = {
      parentId: team.id,
    }

    await expect(orgStructureService.update("ws-1", department.id, input)).rejects.toThrow(
      "Tuzilma o'z ichiga ko'chirilishi mumkin emas"
    )
    expect(updateOrgUnit).not.toHaveBeenCalled()
  })

  it("lets a unit be edited while its saved manager is no longer a member, but rejects a new non-member manager", async () => {
    listOrgUnits.mockResolvedValue([createUnit({ id: "department-org", type: "DEPARTMENT", managerUserId: "user-gone" })])
    listOrgStructureMembers.mockResolvedValue([createMember({ userId: "user-1" })])

    const { orgStructureService } = await import("@/lib/server/services/org-structure")
    const input: OrgUnitUpdateInput = { name: "Savdo", managerUserId: "user-gone" }

    await orgStructureService.update("ws-1", "department-org", input)
    expect(updateOrgUnit).toHaveBeenCalledWith("ws-1", "department-org", expect.objectContaining({ name: "Savdo" }))

    await expect(
      orgStructureService.update("ws-1", "department-org", { managerUserId: "user-stranger" })
    ).rejects.toThrow("Manager workspace a'zosi emas")
    expect(updateOrgUnit).toHaveBeenCalledTimes(1)
  })
})
