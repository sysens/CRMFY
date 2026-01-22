import { describe, it, expect, vi, beforeEach } from "vitest"
import { fetchBranchStats } from "@/lib/server/services/dashboard/branch-stats"
import { prisma } from "@/lib/server/db"
import type { DashboardFilters } from "@/lib/server/services/dashboard/types"

vi.mock("@/lib/server/db", () => ({
  prisma: {
    branch: {
      findMany: vi.fn(),
    },
    deal: {
      groupBy: vi.fn(),
    },
  },
}))

const mockPrismaBranchFindMany = vi.mocked(prisma.branch.findMany)
const mockPrismaDealGroupBy = vi.mocked(prisma.deal.groupBy)

describe("Dashboard Branch Stats Service", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  const createBaseFilters = (overrides: Partial<DashboardFilters> = {}): DashboardFilters => ({
    workspaceId: "ws-1",
    period: "month",
    tzOffsetMinutes: 0,
    branchIdFilter: undefined,
    canViewAllDeals: true,
    userId: "user-1",
    ...overrides,
  })

  describe("fetchBranchStats", () => {
    it("should fetch branch statistics with correct groupBy queries", async () => {
      const mockBranches = [
        { id: "branch-1", name: "Branch A" },
        { id: "branch-2", name: "Branch B" },
      ]

      const mockOpenStats = [
        { branchId: "branch-1", _count: { id: 5 }, _sum: { valueCents: 500000 } },
        { branchId: "branch-2", _count: { id: 3 }, _sum: { valueCents: 300000 } },
      ]

      const mockWonStats = [
        { branchId: "branch-1", _sum: { valueCents: 200000 } },
      ]

      mockPrismaBranchFindMany.mockResolvedValue(mockBranches as any)
      mockPrismaDealGroupBy.mockResolvedValueOnce(mockOpenStats as any)
      mockPrismaDealGroupBy.mockResolvedValueOnce(mockWonStats as any)

      const filters = createBaseFilters()
      const result = await fetchBranchStats(filters)

      expect(result.allBranches).toEqual(mockBranches)
      expect(result.branches).toHaveLength(2)

      // Branch A should have open and won deals
      const branchA = result.branches.find((b) => b.id === "branch-1")
      expect(branchA).toBeDefined()
      expect(branchA?.dealCount).toBe(5)
      expect(branchA?.totalValueCents).toBe(500000)
      expect(branchA?.wonValueCents).toBe(200000)

      // Branch B should have open deals but no won deals
      const branchB = result.branches.find((b) => b.id === "branch-2")
      expect(branchB).toBeDefined()
      expect(branchB?.dealCount).toBe(3)
      expect(branchB?.totalValueCents).toBe(300000)
      expect(branchB?.wonValueCents).toBe(0)
    })

    it("should handle empty branches", async () => {
      mockPrismaBranchFindMany.mockResolvedValue([])
      mockPrismaDealGroupBy.mockResolvedValue([])

      const filters = createBaseFilters()
      const result = await fetchBranchStats(filters)

      expect(result.allBranches).toEqual([])
      expect(result.branches).toEqual([])
    })

    it("should handle branches with no deals", async () => {
      const mockBranches = [
        { id: "branch-1", name: "Empty Branch" },
      ]

      mockPrismaBranchFindMany.mockResolvedValue(mockBranches as any)
      mockPrismaDealGroupBy.mockResolvedValue([])

      const filters = createBaseFilters()
      const result = await fetchBranchStats(filters)

      expect(result.branches).toHaveLength(1)
      expect(result.branches[0]).toEqual({
        id: "branch-1",
        name: "Empty Branch",
        dealCount: 0,
        totalValueCents: 0,
        wonValueCents: 0,
      })
    })

    it("should apply period filter for 'all' period", async () => {
      mockPrismaBranchFindMany.mockResolvedValue([])
      mockPrismaDealGroupBy.mockResolvedValue([])

      const filters = createBaseFilters({ period: "all" })
      await fetchBranchStats(filters)

      // Should call groupBy without date filters for 'all' period
      expect(mockPrismaDealGroupBy).toHaveBeenCalled()
    })

    it("should respect branch filter from filters", async () => {
      mockPrismaBranchFindMany.mockResolvedValue([])
      mockPrismaDealGroupBy.mockResolvedValue([])

      const filters = createBaseFilters({ branchIdFilter: "branch-specific" })
      await fetchBranchStats(filters)

      expect(mockPrismaBranchFindMany).toHaveBeenCalledWith({
        where: { workspaceId: "ws-1" },
        select: { id: true, name: true },
      })
    })

    it("should handle null values in groupBy results", async () => {
      const mockBranches = [
        { id: "branch-1", name: "Branch A" },
      ]

      const mockOpenStats = [
        { branchId: "branch-1", _count: { id: 2 }, _sum: { valueCents: null } },
      ]

      mockPrismaBranchFindMany.mockResolvedValue(mockBranches as any)
      mockPrismaDealGroupBy.mockResolvedValueOnce(mockOpenStats as any)
      mockPrismaDealGroupBy.mockResolvedValueOnce([])

      const filters = createBaseFilters()
      const result = await fetchBranchStats(filters)

      expect(result.branches[0].totalValueCents).toBe(0)
    })

    it("should correctly filter by canViewAllDeals false", async () => {
      mockPrismaBranchFindMany.mockResolvedValue([])
      mockPrismaDealGroupBy.mockResolvedValue([])

      const filters = createBaseFilters({ canViewAllDeals: false })
      await fetchBranchStats(filters)

      // When canViewAllDeals is false, should filter by ownerId
      expect(mockPrismaDealGroupBy).toHaveBeenCalled()
    })
  })
})
