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
})
