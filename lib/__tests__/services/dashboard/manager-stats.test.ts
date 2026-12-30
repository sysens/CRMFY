import { describe, it, expect, vi, beforeEach } from "vitest"
import { fetchManagerStats, fetchLeadSourceStats } from "@/lib/server/services/dashboard/manager-stats"
import { prisma } from "@/lib/server/db"
import type { DashboardFilters } from "@/lib/server/services/dashboard/types"
import type { WorkspaceMember, LeadSource } from "@prisma/client"

interface MockMember {
  userId: string
  user: { id: string; name: string }
  role: string
}

interface MockLeadSource {
  id: string
  name: string
}

interface MockDealGroupByResult {
  ownerId?: string
  leadSourceId?: string
  _count: { id: number }
  _sum: { valueCents: number | null }
}

vi.mock("@/lib/server/db", () => ({
  prisma: {
    workspaceMember: {
      findMany: vi.fn(),
    },
    deal: {
      groupBy: vi.fn(),
    },
    leadSource: {
      findMany: vi.fn(),
    },
  },
}))

const mockPrismaWorkspaceMemberFindMany = vi.mocked(prisma.workspaceMember.findMany)
const mockPrismaDealGroupBy = vi.mocked(prisma.deal.groupBy)
const mockPrismaLeadSourceFindMany = vi.mocked(prisma.leadSource.findMany)

describe("Dashboard Manager Stats Service", () => {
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

    describe("fetchManagerStats", () => {
      it("should fetch manager statistics with optimized groupBy queries", async () => {
        const mockMembers: MockMember[] = [
          { userId: "user-1", user: { id: "user-1", name: "Manager A" }, role: "MANAGER" },
          { userId: "user-2", user: { id: "user-2", name: "Manager B" }, role: "MANAGER" },
        ]

        const mockDealStats: MockDealGroupByResult[] = [
          { ownerId: "user-1", _count: { id: 10 }, _sum: { valueCents: 1000000 } },
          { ownerId: "user-2", _count: { id: 5 }, _sum: { valueCents: 500000 } },
        ]

        mockPrismaWorkspaceMemberFindMany.mockResolvedValue(mockMembers as unknown as WorkspaceMember[])
        mockPrismaDealGroupBy.mockResolvedValue(mockDealStats as Awaited<ReturnType<typeof prisma.deal.groupBy>>)

      const filters = createBaseFilters()
      const result = await fetchManagerStats(filters)

      expect(result).toHaveLength(2)

      const managerA = result.find((m) => m.id === "user-1")
      expect(managerA).toBeDefined()
      expect(managerA?.dealCount).toBe(10)
      expect(managerA?.totalValueCents).toBe(1000000)
      expect(managerA?.name).toBe("Manager A")

      const managerB = result.find((m) => m.id === "user-2")
      expect(managerB).toBeDefined()
      expect(managerB?.dealCount).toBe(5)
      expect(managerB?.totalValueCents).toBe(500000)
    })

    it("should handle managers with no deals", async () => {
      const mockMembers: MockMember[] = [
        { userId: "user-1", user: { id: "user-1", name: "Manager A" }, role: "MANAGER" },
      ]

      mockPrismaWorkspaceMemberFindMany.mockResolvedValue(mockMembers as unknown as WorkspaceMember[])
      mockPrismaDealGroupBy.mockResolvedValue([] as Awaited<ReturnType<typeof prisma.deal.groupBy>>)

      const filters = createBaseFilters()
      const result = await fetchManagerStats(filters)

      expect(result).toHaveLength(1)
      expect(result[0]).toEqual({
        id: "user-1",
        name: "Manager A",
        dealCount: 0,
        totalValueCents: 0,
      })
    })

    it("should return empty array when no managers exist", async () => {
      mockPrismaWorkspaceMemberFindMany.mockResolvedValue([])
      mockPrismaDealGroupBy.mockResolvedValue([])

      const filters = createBaseFilters()
      const result = await fetchManagerStats(filters)

      expect(result).toEqual([])
    })

    it("should filter by branch when branchIdFilter is set", async () => {
      mockPrismaWorkspaceMemberFindMany.mockResolvedValue([])
      mockPrismaDealGroupBy.mockResolvedValue([])

      const filters = createBaseFilters({ branchIdFilter: "branch-1" })
      await fetchManagerStats(filters)

      expect(mockPrismaDealGroupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            OR: expect.arrayContaining([{ branchId: "branch-1" }]),
          }),
        })
      )
    })

    it("should handle null values in groupBy results", async () => {
      const mockMembers: MockMember[] = [
        { userId: "user-1", user: { id: "user-1", name: "Manager A" }, role: "MANAGER" },
      ]

      const mockDealStatsWithNull: MockDealGroupByResult[] = [
        { ownerId: "user-1", _count: { id: 0 }, _sum: { valueCents: null } },
      ]

      mockPrismaWorkspaceMemberFindMany.mockResolvedValue(mockMembers as unknown as WorkspaceMember[])
      mockPrismaDealGroupBy.mockResolvedValue(mockDealStatsWithNull as Awaited<ReturnType<typeof prisma.deal.groupBy>>)

      const filters = createBaseFilters()
      const result = await fetchManagerStats(filters)

      expect(result[0].totalValueCents).toBe(0)
    })

    it("should apply correct period filter", async () => {
      mockPrismaWorkspaceMemberFindMany.mockResolvedValue([])
      mockPrismaDealGroupBy.mockResolvedValue([])

      const filters = createBaseFilters({ period: "week" })
      await fetchManagerStats(filters)

      // Should call groupBy with date filter
      expect(mockPrismaDealGroupBy).toHaveBeenCalled()
    })
  })

    describe("fetchLeadSourceStats", () => {
      it("should fetch lead source statistics with optimized groupBy queries", async () => {
        const mockLeadSources: MockLeadSource[] = [
          { id: "ls-1", name: "Website" },
          { id: "ls-2", name: "Referral" },
        ]

        const mockDealStats: MockDealGroupByResult[] = [
          { leadSourceId: "ls-1", _count: { id: 15 }, _sum: { valueCents: 1500000 } },
          { leadSourceId: "ls-2", _count: { id: 8 }, _sum: { valueCents: 800000 } },
        ]

        mockPrismaLeadSourceFindMany.mockResolvedValue(mockLeadSources as LeadSource[])
        mockPrismaDealGroupBy.mockResolvedValue(mockDealStats as Awaited<ReturnType<typeof prisma.deal.groupBy>>)

      const filters = createBaseFilters()
      const result = await fetchLeadSourceStats(filters)

      expect(result).toHaveLength(2)

      const website = result.find((ls) => ls.id === "ls-1")
      expect(website).toBeDefined()
      expect(website?.dealCount).toBe(15)
      expect(website?.totalValueCents).toBe(1500000)
      expect(website?.name).toBe("Website")
    })

    it("should handle lead sources with no deals", async () => {
      const mockLeadSources: MockLeadSource[] = [
        { id: "ls-1", name: "Empty Source" },
      ]

      mockPrismaLeadSourceFindMany.mockResolvedValue(mockLeadSources as LeadSource[])
      mockPrismaDealGroupBy.mockResolvedValue([] as Awaited<ReturnType<typeof prisma.deal.groupBy>>)

      const filters = createBaseFilters()
      const result = await fetchLeadSourceStats(filters)

      expect(result).toHaveLength(1)
      expect(result[0]).toEqual({
        id: "ls-1",
        name: "Empty Source",
        dealCount: 0,
        totalValueCents: 0,
      })
    })

    it("should return empty array when no lead sources exist", async () => {
      mockPrismaLeadSourceFindMany.mockResolvedValue([])
      mockPrismaDealGroupBy.mockResolvedValue([])

      const filters = createBaseFilters()
      const result = await fetchLeadSourceStats(filters)

      expect(result).toEqual([])
    })

    it("should filter by workspace correctly", async () => {
      mockPrismaLeadSourceFindMany.mockResolvedValue([])
      mockPrismaDealGroupBy.mockResolvedValue([])

      const filters = createBaseFilters({ workspaceId: "ws-specific" })
      await fetchLeadSourceStats(filters)

      expect(mockPrismaLeadSourceFindMany).toHaveBeenCalledWith({
        where: { workspaceId: "ws-specific" },
        select: { id: true, name: true },
      })
    })

    it("should handle null values in groupBy results", async () => {
      const mockLeadSources: MockLeadSource[] = [
        { id: "ls-1", name: "Source A" },
      ]

      const mockDealStats: MockDealGroupByResult[] = [
        { leadSourceId: "ls-1", _count: { id: 2 }, _sum: { valueCents: null } },
      ]

      mockPrismaLeadSourceFindMany.mockResolvedValue(mockLeadSources as LeadSource[])
      mockPrismaDealGroupBy.mockResolvedValue(mockDealStats as Awaited<ReturnType<typeof prisma.deal.groupBy>>)

      const filters = createBaseFilters()
      const result = await fetchLeadSourceStats(filters)

      expect(result[0].totalValueCents).toBe(0)
    })

    it("should apply period filter for 'all' period", async () => {
      mockPrismaLeadSourceFindMany.mockResolvedValue([])
      mockPrismaDealGroupBy.mockResolvedValue([])

      const filters = createBaseFilters({ period: "all" })
      await fetchLeadSourceStats(filters)

      expect(mockPrismaDealGroupBy).toHaveBeenCalled()
    })
  })
})
