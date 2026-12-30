import { beforeEach, describe, expect, it, vi } from "vitest"

import { DEAL_STAGE_REQUIRED_ERROR, ensurePipelineScope, ensureStageScope } from "@/lib/server/pipeline-scope"

const mocks = vi.hoisted(() => ({
  findPipeline: vi.fn(),
  findStage: vi.fn(),
  hasPermissionForAuth: vi.fn(),
  resolveMembershipOrgUnitId: vi.fn(),
  getWorkspaceRootOrgUnitId: vi.fn(),
  isOrgUnitInScope: vi.fn(),
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    pipeline: {
      findFirst: mocks.findPipeline,
    },
    stage: {
      findFirst: mocks.findStage,
    },
  },
}))

vi.mock("@/lib/server/permissions", () => ({
  hasPermissionForAuth: mocks.hasPermissionForAuth,
}))

vi.mock("@/lib/server/services/org-structure", () => ({
  orgStructureService: {
    resolveMembershipOrgUnitId: mocks.resolveMembershipOrgUnitId,
    getWorkspaceRootOrgUnitId: mocks.getWorkspaceRootOrgUnitId,
    isOrgUnitInScope: mocks.isOrgUnitInScope,
  },
}))

type ScopedAuth = Parameters<typeof ensurePipelineScope>[0]

function createAuth(orgUnitId: string | null, departmentId: string | null, manage = false): ScopedAuth {
  mocks.hasPermissionForAuth.mockResolvedValue(manage)
  mocks.resolveMembershipOrgUnitId.mockResolvedValue(orgUnitId)
  mocks.getWorkspaceRootOrgUnitId.mockResolvedValue("org-root")
  mocks.isOrgUnitInScope.mockImplementation(
    async (_workspaceId: string, viewerOrgUnitId: string | null, targetOrgUnitId: string | null) =>
      manage || viewerOrgUnitId === targetOrgUnitId
  )

  return {
    user: {
      id: "user-1",
      email: "agent@example.com",
      isAdmin: manage,
      createdAt: new Date(),
    },
    workspace: {
      id: "ws-1",
      name: "Workspace",
      createdAt: new Date(),
      hasBranches: false,
      autoAssignLeads: false,
      structureMode: "FLAT",
    },
    membership: {
      workspaceId: "ws-1",
      userId: "user-1",
      role: manage ? "admin" : "manager",
      departmentId,
      branchId: null,
      orgUnitId,
      joinedAt: new Date(),
      permissions: [],
    },
    session: {
      id: "sess-1",
      userId: "user-1",
      workspaceId: "ws-1",
      expiresAt: new Date(Date.now() + 60_000),
      createdAt: new Date(),
      updatedAt: new Date(),
      ipAddress: null,
      userAgent: null,
    },
  } as ScopedAuth
}

describe("pipeline scope", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("allows access when pipeline belongs to the user's org scope", async () => {
    mocks.findPipeline.mockResolvedValue({
      id: "pipe-1",
      departmentId: "dep-1",
      orgUnitId: "org-1",
    })
    const auth = createAuth("org-1", "dep-1")

    const result = await ensurePipelineScope(auth, "ws-1", "pipe-1")

    expect(result).toEqual({
      value: {
        id: "pipe-1",
        departmentId: "dep-1",
        orgUnitId: "org-1",
      },
    })
  })

  it("blocks access when stage belongs to another org scope", async () => {
    mocks.findStage.mockResolvedValue({
      id: "stage-1",
      pipelineId: "pipe-2",
      pipeline: {
        id: "pipe-2",
        departmentId: "dep-2",
        orgUnitId: "org-2",
      },
    })
    const auth = createAuth("org-1", "dep-1")

    const result = await ensureStageScope(auth, "ws-1", "stage-1")

    expect(result).toEqual({
      failure: {
        error: "Forbidden: Stage outside of your org scope",
        status: 403,
      },
    })
  })

  it("allows supervisor override via workspace:manage permission", async () => {
    mocks.findStage.mockResolvedValue({
      id: "stage-1",
      pipelineId: "pipe-2",
      pipeline: {
        id: "pipe-2",
        departmentId: "dep-2",
        orgUnitId: "org-2",
      },
    })
    const auth = createAuth("org-1", "dep-1", true)

    const result = await ensureStageScope(auth, "ws-1", "stage-1")

    expect(result).toEqual({
      value: {
        id: "stage-1",
        pipelineId: "pipe-2",
        pipeline: {
          id: "pipe-2",
          departmentId: "dep-2",
          orgUnitId: "org-2",
        },
      },
    })
  })

  it("refuses a stage of a non-deals pipeline when a deal is placed on it", async () => {
    const auth = createAuth("org-1", "dep-1")
    const stage = (entityType: string) => ({
      id: "stage-1",
      pipelineId: "pipe-1",
      pipeline: { id: "pipe-1", departmentId: "dep-1", orgUnitId: "org-1", entityType },
    })

    mocks.findStage.mockResolvedValue(stage("leads"))
    expect((await ensureStageScope(auth, "ws-1", "stage-1", "deals")).failure).toEqual({
      error: DEAL_STAGE_REQUIRED_ERROR,
      status: 400,
    })
    expect((await ensureStageScope(auth, "ws-1", "stage-1")).failure).toBeUndefined()

    mocks.findStage.mockResolvedValue(stage("deals"))
    expect((await ensureStageScope(auth, "ws-1", "stage-1", "deals")).value?.id).toBe("stage-1")
  })
})
