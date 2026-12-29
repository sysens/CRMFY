import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { OrgStructureValidationError } from "./org-structure.errors"
import type {
  OrgStructureFilters,
  OrgStructureMemberRecord,
  OrgUnitCreateInput,
  OrgStructureWorkspaceRecord,
  OrgUnitManagerAssignmentInput,
  OrgUnitRecord,
  OrgUnitUpdateInput,
  WorkspaceStructureModeValue,
} from "./org-structure.types"

type OrgUnitRow = {
  id: string
  workspaceId: string
  parentId: string | null
  type: "ROOT" | "BRANCH" | "DEPARTMENT" | "TEAM" | "POSITION" | "CUSTOM"
  name: string
  managerUserId: string | null
  sortOrder: number
  isActive: boolean
  createdAt: Date
  updatedAt: Date
  manager: {
    id: string
    name: string | null
    email: string
  } | null
  branchCompat: Array<{ id: string }>
  departmentCompat: Array<{ id: string }>
}

const orgUnitSelect = {
  id: true,
  workspaceId: true,
  parentId: true,
  type: true,
  name: true,
  managerUserId: true,
  sortOrder: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  manager: {
    select: {
      id: true,
      name: true,
      email: true,
    },
  },
  branchCompat: {
    select: {
      id: true,
    },
  },
  departmentCompat: {
    select: {
      id: true,
    },
  },
} as const

const workspaceOrgStructureSelect = {
  id: true,
  name: true,
  hasBranches: true,
  structureMode: true,
} as const

const DEFAULT_DEPARTMENT_NAMES = ["Call Center", "Sotuv", "Hujjatlar"] as const

function mapOrgUnitRow(row: OrgUnitRow): OrgUnitRecord {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    parentId: row.parentId,
    type: row.type,
    name: row.name,
    managerUserId: row.managerUserId,
    sortOrder: row.sortOrder,
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    manager: row.manager,
    compatibility: {
      branchId: row.branchCompat[0]?.id ?? null,
      departmentId: row.departmentCompat[0]?.id ?? null,
    },
  }
}

function buildRootOrgUnitId(workspaceId: string): string {
  return `root_${workspaceId}`
}

async function ensureWorkspaceRootOrgUnit(
  tx: TransactionClient | typeof prisma,
  workspaceId: string
): Promise<string> {
  const workspace = await tx.workspace.findUniqueOrThrow({
    where: { id: workspaceId },
    select: {
      id: true,
      name: true,
    },
  })

  const existingRoot = await tx.orgUnit.findFirst({
    where: {
      workspaceId,
      type: "ROOT",
    },
    select: { id: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  })

  if (existingRoot) {
    await tx.orgUnit.update({
      where: { id: existingRoot.id },
      data: {
        name: workspace.name,
        parentId: null,
        sortOrder: -100,
        isActive: true,
      },
    })
    return existingRoot.id
  }

  const createdRoot = await tx.orgUnit.create({
    data: {
      id: buildRootOrgUnitId(workspaceId),
      workspaceId,
      parentId: null,
      type: "ROOT",
      name: workspace.name,
      sortOrder: -100,
      isActive: true,
    },
    select: { id: true },
  })

  return createdRoot.id
}

async function needsCompatibilityBackfill(workspaceId: string): Promise<boolean> {
  const [
    rootCount,
    departmentOrgUnitCount,
    missingBranchOrgUnits,
    missingDepartmentOrgUnits,
    missingMemberOrgUnits,
  ] = await Promise.all([
    prisma.orgUnit.count({
      where: {
        workspaceId,
        type: "ROOT",
      },
    }),
    prisma.orgUnit.count({
      where: {
        workspaceId,
        type: "DEPARTMENT",
      },
    }),
    prisma.branch.count({
      where: {
        workspaceId,
        orgUnitId: null,
      },
    }),
    prisma.department.count({
      where: {
        workspaceId,
        orgUnitId: null,
      },
    }),
    prisma.workspaceMember.count({
      where: {
        workspaceId,
        orgUnitId: null,
      },
    }),
  ])

  return (
    rootCount === 0 ||
    departmentOrgUnitCount === 0 ||
    missingBranchOrgUnits > 0 ||
    missingDepartmentOrgUnits > 0 ||
    missingMemberOrgUnits > 0
  )
}

export async function ensureCompatibilityBackfill(workspaceId: string): Promise<void> {
  if (!(await needsCompatibilityBackfill(workspaceId))) {
    return
  }

  await prisma.$transaction(async (tx) => {
    const rootOrgUnitId = await ensureWorkspaceRootOrgUnit(tx, workspaceId)

    const branches = await tx.branch.findMany({
      where: { workspaceId },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        name: true,
        orgUnitId: true,
      },
    })

    const branchOrgUnitIds = new Map<string, string>()
    for (const [index, branch] of branches.entries()) {
      if (!branch.orgUnitId) {
        const orgUnit = await tx.orgUnit.create({
          data: {
            workspaceId,
            parentId: rootOrgUnitId,
            type: "BRANCH",
            name: branch.name,
            sortOrder: index,
          },
          select: { id: true },
        })
        await tx.branch.update({
          where: { id: branch.id },
          data: { orgUnitId: orgUnit.id },
        })
        branchOrgUnitIds.set(branch.id, orgUnit.id)
        continue
      }

      await tx.orgUnit.updateMany({
        where: { id: branch.orgUnitId, workspaceId },
        data: {
          type: "BRANCH",
          name: branch.name,
          parentId: rootOrgUnitId,
          sortOrder: index,
        },
      })
      branchOrgUnitIds.set(branch.id, branch.orgUnitId)
    }

    const departments = await tx.department.findMany({
      where: { workspaceId },
      orderBy: [{ branchId: "asc" }, { name: "asc" }],
      select: {
        id: true,
        branchId: true,
        name: true,
        orgUnitId: true,
      },
    })

    for (const [index, department] of departments.entries()) {
      const parentId = (department.branchId ? branchOrgUnitIds.get(department.branchId) : null) ?? rootOrgUnitId
      if (!department.orgUnitId) {
        const orgUnit = await tx.orgUnit.create({
          data: {
            workspaceId,
            parentId,
            type: "DEPARTMENT",
            name: department.name,
            sortOrder: index,
          },
          select: { id: true },
        })
        await tx.department.update({
          where: { id: department.id },
          data: { orgUnitId: orgUnit.id },
        })
        continue
      }

      await tx.orgUnit.updateMany({
        where: { id: department.orgUnitId, workspaceId },
        data: {
          type: "DEPARTMENT",
          name: department.name,
          parentId,
          sortOrder: index,
        },
      })
    }

    const departmentOrgUnitCount = await tx.orgUnit.count({
      where: {
        workspaceId,
        type: "DEPARTMENT",
      },
    })

    if (departmentOrgUnitCount === 0) {
      for (const [index, departmentName] of DEFAULT_DEPARTMENT_NAMES.entries()) {
        const orgUnit = await tx.orgUnit.create({
          data: {
            workspaceId,
            parentId: rootOrgUnitId,
            type: "DEPARTMENT",
            name: departmentName,
            sortOrder: index,
          },
          select: { id: true },
        })

        await tx.department.create({
          data: {
            workspaceId,
            branchId: null,
            name: departmentName,
            orgUnitId: orgUnit.id,
          },
        })
      }

      await tx.workspace.updateMany({
        where: {
          id: workspaceId,
          structureMode: "FLAT",
        },
        data: {
          structureMode: "DEPARTMENT_ONLY",
        },
      })
    }

    const members = await tx.workspaceMember.findMany({
      where: { workspaceId },
      select: {
        id: true,
        branchId: true,
        departmentId: true,
        orgUnitId: true,
      },
    })

    const departmentsWithOrgUnit = await tx.department.findMany({
      where: { workspaceId },
      select: {
        id: true,
        orgUnitId: true,
      },
    })

    const departmentMap = new Map<string, string>()
    for (const department of departmentsWithOrgUnit) {
      if (department.orgUnitId) {
        departmentMap.set(department.id, department.orgUnitId)
      }
    }

    for (const member of members) {
      const expectedOrgUnitId =
        (member.departmentId ? departmentMap.get(member.departmentId) : null) ??
        (member.branchId ? branchOrgUnitIds.get(member.branchId) : null) ??
        rootOrgUnitId

      if (member.orgUnitId === expectedOrgUnitId) {
        continue
      }

      await tx.workspaceMember.update({
        where: { id: member.id },
        data: {
          orgUnitId: expectedOrgUnitId,
        },
      })
    }
  })
}

export async function getOrgStructureWorkspace(workspaceId: string): Promise<OrgStructureWorkspaceRecord> {
  const workspace = await prisma.workspace.findUniqueOrThrow({
    where: { id: workspaceId },
    select: workspaceOrgStructureSelect,
  })

  return {
    id: workspace.id,
    name: workspace.name,
    hasBranches: workspace.hasBranches,
    structureMode: workspace.structureMode as WorkspaceStructureModeValue,
  }
}

export async function listOrgUnits(filters: OrgStructureFilters): Promise<OrgUnitRecord[]> {
  const rows = (await prisma.orgUnit.findMany({
    where: {
      workspaceId: filters.workspaceId,
      ...(filters.includeInactive ? {} : { isActive: true }),
    },
    select: orgUnitSelect,
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  })) as OrgUnitRow[]

  return rows.map(mapOrgUnitRow)
}

export async function listOrgStructureMembers(workspaceId: string): Promise<OrgStructureMemberRecord[]> {
  return prisma.workspaceMember.findMany({
    where: { workspaceId },
    select: {
      id: true,
      workspaceId: true,
      userId: true,
      role: true,
      branchId: true,
      departmentId: true,
      orgUnitId: true,
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          avatarUrl: true,
        },
      },
    },
    orderBy: [{ user: { name: "asc" } }, { user: { email: "asc" } }],
  })
}

export async function findOrgUnitById(workspaceId: string, orgUnitId: string): Promise<OrgUnitRecord | null> {
  const row = (await prisma.orgUnit.findFirst({
    where: { id: orgUnitId, workspaceId },
    select: orgUnitSelect,
  })) as OrgUnitRow | null

  return row ? mapOrgUnitRow(row) : null
}

export async function resolveOrgUnitIdForMembership(
  workspaceId: string,
  branchId: string | null,
  departmentId: string | null
): Promise<string | null> {
  if (departmentId) {
    const department = await prisma.department.findFirst({
      where: { id: departmentId, workspaceId },
      select: { orgUnitId: true },
    })
    if (department?.orgUnitId) {
      return department.orgUnitId
    }
  }

  if (!branchId) {
    const rootUnit = await prisma.orgUnit.findFirst({
      where: { workspaceId, type: "ROOT" },
      select: { id: true },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    })
    return rootUnit?.id ?? null
  }

  const branch = await prisma.branch.findFirst({
    where: { id: branchId, workspaceId },
    select: { orgUnitId: true },
  })

  if (branch?.orgUnitId) {
    return branch.orgUnitId
  }

  const rootUnit = await prisma.orgUnit.findFirst({
    where: { workspaceId, type: "ROOT" },
    select: { id: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  })
  return rootUnit?.id ?? null
}

export async function createOrgUnit(input: OrgUnitCreateInput): Promise<OrgUnitRecord> {
  return prisma.$transaction(async (tx) => {
    const created = await tx.orgUnit.create({
      data: {
        workspaceId: input.workspaceId,
        parentId: input.parentId ?? null,
        type: input.type,
        name: input.name,
        managerUserId: input.managerUserId ?? null,
        sortOrder: input.sortOrder ?? 0,
        isActive: input.isActive ?? true,
      },
      select: orgUnitSelect,
    }) as OrgUnitRow

    if (input.type === "BRANCH") {
      await tx.branch.create({
        data: {
          workspaceId: input.workspaceId,
          name: input.name,
          address: input.address ?? null,
          orgUnitId: created.id,
        },
      })
    }

    if (input.type === "DEPARTMENT") {
      await tx.department.create({
        data: {
          workspaceId: input.workspaceId,
          branchId: input.branchId ?? null,
          name: input.name,
          orgUnitId: created.id,
        },
      })
    }

    const hydrated = await tx.orgUnit.findFirstOrThrow({
      where: { id: created.id, workspaceId: input.workspaceId },
      select: orgUnitSelect,
    }) as OrgUnitRow

    return mapOrgUnitRow(hydrated)
  })
}

export async function updateOrgUnit(
  workspaceId: string,
  orgUnitId: string,
  input: OrgUnitUpdateInput
): Promise<OrgUnitRecord | null> {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.orgUnit.findFirst({
      where: { id: orgUnitId, workspaceId },
      select: {
        id: true,
        type: true,
      },
    })
    if (!existing) {
      return null
    }

    await tx.orgUnit.update({
      where: { id: orgUnitId },
      data: {
        ...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.managerUserId !== undefined ? { managerUserId: input.managerUserId } : {}),
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    })

    if (existing.type === "BRANCH") {
      await tx.branch.updateMany({
        where: { workspaceId, orgUnitId },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.address !== undefined ? { address: input.address } : {}),
        },
      })
    }

    if (existing.type === "DEPARTMENT") {
      await tx.department.updateMany({
        where: { workspaceId, orgUnitId },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.branchId !== undefined ? { branchId: input.branchId } : {}),
        },
      })
    }

    const hydrated = await tx.orgUnit.findFirst({
      where: { id: orgUnitId, workspaceId },
      select: orgUnitSelect,
    }) as OrgUnitRow | null

    return hydrated ? mapOrgUnitRow(hydrated) : null
  })
}

export async function deleteOrgUnit(workspaceId: string, orgUnitId: string): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.orgUnit.findFirst({
      where: { id: orgUnitId, workspaceId },
      select: {
        type: true,
        branchCompat: { select: { id: true } },
        departmentCompat: { select: { id: true } },
      },
    })
    if (!existing) {
      return false
    }
    if (existing.type === "ROOT") {
      throw new OrgStructureValidationError("Workspace asosiy tuzilmasini o'chirib bo'lmaydi")
    }

    const childCount = await tx.orgUnit.count({
      where: {
        workspaceId,
        parentId: orgUnitId,
      },
    })
    if (childCount > 0) {
      throw new OrgStructureValidationError("Ichida bo'lim yoki jamoalari bor tuzilmani o'chirib bo'lmaydi")
    }

    await tx.workspaceMember.updateMany({
      where: { workspaceId, orgUnitId },
      data: { orgUnitId: null },
    })

    if (existing.type === "DEPARTMENT" && existing.departmentCompat[0]?.id) {
      await tx.department.delete({
        where: { id: existing.departmentCompat[0].id },
      })
    }

    if (existing.type === "BRANCH" && existing.branchCompat[0]?.id) {
      await tx.branch.delete({
        where: { id: existing.branchCompat[0].id },
      })
    }

    if (existing.type !== "BRANCH") {
      await tx.branch.updateMany({
        where: { workspaceId, orgUnitId },
        data: { orgUnitId: null },
      })
    }
    if (existing.type !== "DEPARTMENT") {
      await tx.department.updateMany({
        where: { workspaceId, orgUnitId },
        data: { orgUnitId: null },
      })
    }
    await tx.orgUnit.delete({
      where: { id: orgUnitId },
    })
    return true
  })
}

export async function assignOrgUnitManager(input: OrgUnitManagerAssignmentInput): Promise<OrgUnitRecord | null> {
  const updated = await prisma.orgUnit.updateMany({
    where: {
      id: input.orgUnitId,
      workspaceId: input.workspaceId,
    },
    data: {
      managerUserId: input.managerUserId,
    },
  })

  if (updated.count === 0) {
    return null
  }

  const row = (await prisma.orgUnit.findFirst({
    where: {
      id: input.orgUnitId,
      workspaceId: input.workspaceId,
    },
    select: orgUnitSelect,
  })) as OrgUnitRow | null

  return row ? mapOrgUnitRow(row) : null
}
