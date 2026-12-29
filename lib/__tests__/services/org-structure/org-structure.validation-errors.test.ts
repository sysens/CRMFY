import { beforeEach, describe, expect, it, vi } from "vitest"

const repositoryMocks = vi.hoisted(() => ({
  ensureCompatibilityBackfill: vi.fn(),
  getOrgStructureWorkspace: vi.fn(),
  listOrgUnits: vi.fn(),
  listOrgStructureMembers: vi.fn(),
  findOrgUnitById: vi.fn(),
  createOrgUnit: vi.fn(),
  updateOrgUnit: vi.fn(),
  deleteOrgUnit: vi.fn(),
  assignOrgUnitManager: vi.fn(),
  resolveOrgUnitIdForMembership: vi.fn(),
}))

vi.mock("@/lib/server/services/org-structure/org-structure.repository", () => repositoryMocks)

vi.mock("@/lib/server/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

describe("org-structure validation errors map to HTTP 400", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    repositoryMocks.ensureCompatibilityBackfill.mockResolvedValue(undefined)
    repositoryMocks.getOrgStructureWorkspace.mockResolvedValue({ id: "ws-1", name: "W", hasBranches: false, structureMode: "FLAT" })
    repositoryMocks.listOrgUnits.mockResolvedValue([])
    repositoryMocks.listOrgStructureMembers.mockResolvedValue([])
  })

  it("throws OrgStructureValidationError for an unknown manager and the route maps it to 400", async () => {
    const { orgStructureService, OrgStructureValidationError } = await import("@/lib/server/services/org-structure")
    const { toOrgStructureErrorResponse } = await import("@/app/api/org-structure/_errors")

    const error = await orgStructureService
      .create({ workspaceId: "ws-1", type: "BRANCH", name: "Filial", managerUserId: "stranger" })
      .catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(OrgStructureValidationError)
    const response = toOrgStructureErrorResponse(error)
    if (!response) throw new Error("expected a 400 response")
    expect(response.status).toBe(400)
    const body = await response.json()
    expect(body.error).toBe("Manager workspace a'zosi emas")
    expect(repositoryMocks.createOrgUnit).not.toHaveBeenCalled()
  })

  it("rejects ROOT creation with a 400 validation error", async () => {
    const { orgStructureService } = await import("@/lib/server/services/org-structure")
    const { toOrgStructureErrorResponse } = await import("@/app/api/org-structure/_errors")

    const error = await orgStructureService
      .create({ workspaceId: "ws-1", type: "ROOT", name: "Root" })
      .catch((caught: unknown) => caught)

    expect(toOrgStructureErrorResponse(error)?.status).toBe(400)
  })
})
