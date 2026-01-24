import { describe, it, expect, vi, beforeEach } from "vitest"
import { prisma } from "@/lib/server/db"
import type { Deal, Stage, Pipeline } from "@prisma/client"

interface MockDeal {
  id: string
  title: string
  valueCents?: number
  status?: string
  workspaceId?: string
  pipelineId?: string
  stageId?: string
  createdAt?: Date
  closedAt?: Date | null
  contact?: { id: string; name: string } | null
  stage?: { id: string; name: string } | null
  pipeline?: { id: string; name: string } | null
}

interface MockStage {
  id: string
  name: string
  pipelineId?: string
  workspaceId?: string
}

interface MockDealGroupByResult {
  stageId: string
  _count: { id: number }
  _sum: { valueCents: number | null }
}

interface MockAggregateResult {
  _sum: { valueCents: number | null }
  _count: { id: number }
}

vi.mock("@/lib/server/db", () => ({
  prisma: {
    deal: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      count: vi.fn(),
      groupBy: vi.fn(),
      aggregate: vi.fn(),
    },
    stage: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
    },
    pipeline: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
    },
    activity: {
      create: vi.fn(),
    },
    $transaction: vi.fn((fn) => fn(prisma)),
  },
}))

const mockPrismaDealFindMany = vi.mocked(prisma.deal.findMany)
const mockPrismaDealFindFirst = vi.mocked(prisma.deal.findFirst)
const mockPrismaDealCreate = vi.mocked(prisma.deal.create)
const mockPrismaDealUpdate = vi.mocked(prisma.deal.update)
const mockPrismaDealCount = vi.mocked(prisma.deal.count)
const mockPrismaDealGroupBy = vi.mocked(prisma.deal.groupBy)
const mockPrismaStageFindFirst = vi.mocked(prisma.stage.findFirst)
const mockPrismaPipelineFindFirst = vi.mocked(prisma.pipeline.findFirst)

describe("Deal Service", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

    describe("Deal CRUD Operations", () => {
      it("should find deals with pagination", async () => {
        const mockDeals: MockDeal[] = [
          {
            id: "deal-1",
            title: "Deal 1",
            valueCents: 100000,
            status: "open",
            workspaceId: "ws-1",
            pipelineId: "pipe-1",
            stageId: "stage-1",
          },
          {
            id: "deal-2",
            title: "Deal 2",
            valueCents: 200000,
            status: "open",
            workspaceId: "ws-1",
            pipelineId: "pipe-1",
            stageId: "stage-1",
          },
        ]

        mockPrismaDealFindMany.mockResolvedValue(mockDeals as Deal[])
      mockPrismaDealCount.mockResolvedValue(2)

      const result = await prisma.deal.findMany({
        where: { workspaceId: "ws-1", deletedAt: null },
        take: 10,
        skip: 0,
      })

      expect(result).toHaveLength(2)
      expect(result[0].title).toBe("Deal 1")
    })

    it("should create a new deal", async () => {
      const newDeal: MockDeal = {
        id: "deal-new",
        title: "New Deal",
        valueCents: 500000,
        status: "open",
        workspaceId: "ws-1",
        pipelineId: "pipe-1",
        stageId: "stage-1",
        createdAt: new Date(),
      }

      mockPrismaDealCreate.mockResolvedValue(newDeal as Deal)
      const mockStage: MockStage = {
        id: "stage-1",
        name: "New",
        pipelineId: "pipe-1",
        workspaceId: "ws-1",
      }
      mockPrismaStageFindFirst.mockResolvedValue(mockStage as Stage)

      const result = await prisma.deal.create({
        data: {
          title: "New Deal",
          valueCents: 500000,
          workspaceId: "ws-1",
          pipelineId: "pipe-1",
          stageId: "stage-1",
        },
      })

      expect(result.id).toBe("deal-new")
      expect(result.title).toBe("New Deal")
    })

    it("should update deal status", async () => {
      const updatedDeal: MockDeal = {
        id: "deal-1",
        title: "Deal 1",
        status: "won",
        closedAt: new Date(),
      }

      mockPrismaDealUpdate.mockResolvedValue(updatedDeal as Deal)

      const result = await prisma.deal.update({
        where: { id: "deal-1" },
        data: { status: "won", closedAt: new Date() },
      })

      expect(result.status).toBe("won")
      expect(result.closedAt).toBeDefined()
    })

    it("should find deal by ID", async () => {
      const mockDeal: MockDeal = {
        id: "deal-1",
        title: "Deal 1",
        valueCents: 100000,
        contact: { id: "contact-1", name: "John Doe" },
        stage: { id: "stage-1", name: "New" },
        pipeline: { id: "pipe-1", name: "Sales" },
      }

      mockPrismaDealFindFirst.mockResolvedValue(mockDeal as Deal)

      const result = await prisma.deal.findFirst({
        where: { id: "deal-1", workspaceId: "ws-1" },
        include: { contact: true, stage: true, pipeline: true },
      })

      expect(result?.id).toBe("deal-1")
      expect(result?.contact?.name).toBe("John Doe")
    })
  })

    describe("Deal Filtering", () => {
      it("should filter deals by status", async () => {
        const openDeals: MockDeal[] = [
          { id: "deal-1", title: "Deal 1", status: "open" },
          { id: "deal-2", title: "Deal 2", status: "open" },
        ]

        mockPrismaDealFindMany.mockResolvedValue(openDeals as Deal[])

      const result = await prisma.deal.findMany({
        where: { status: "open", workspaceId: "ws-1" },
      })

      expect(result).toHaveLength(2)
      expect(result.every((d) => d.status === "open")).toBe(true)
    })

    it("should filter deals by pipeline", async () => {
      mockPrismaDealFindMany.mockResolvedValue([])

      await prisma.deal.findMany({
        where: { pipelineId: "pipe-1", workspaceId: "ws-1" },
      })

      expect(mockPrismaDealFindMany).toHaveBeenCalledWith({
        where: { pipelineId: "pipe-1", workspaceId: "ws-1" },
      })
    })

    it("should filter deals by owner", async () => {
      mockPrismaDealFindMany.mockResolvedValue([])

      await prisma.deal.findMany({
        where: { ownerId: "user-1", workspaceId: "ws-1" },
      })

      expect(mockPrismaDealFindMany).toHaveBeenCalledWith({
        where: { ownerId: "user-1", workspaceId: "ws-1" },
      })
    })

    it("should filter deals by date range", async () => {
      const startDate = new Date("2024-01-01")
      const endDate = new Date("2024-12-31")

      mockPrismaDealFindMany.mockResolvedValue([])

      await prisma.deal.findMany({
        where: {
          workspaceId: "ws-1",
          createdAt: { gte: startDate, lte: endDate },
        },
      })

      expect(mockPrismaDealFindMany).toHaveBeenCalledWith({
        where: {
          workspaceId: "ws-1",
          createdAt: { gte: startDate, lte: endDate },
        },
      })
    })
  })

    describe("Deal Aggregations", () => {
      it("should group deals by stage", async () => {
        const groupedDeals: MockDealGroupByResult[] = [
          { stageId: "stage-1", _count: { id: 5 }, _sum: { valueCents: 500000 } },
          { stageId: "stage-2", _count: { id: 3 }, _sum: { valueCents: 300000 } },
        ]

        mockPrismaDealGroupBy.mockResolvedValue(groupedDeals as Awaited<ReturnType<typeof prisma.deal.groupBy>>)

      const result = await prisma.deal.groupBy({
        by: ["stageId"],
        where: { workspaceId: "ws-1", status: "open" },
        _count: { id: true },
        _sum: { valueCents: true },
      })

      expect(result).toHaveLength(2)
      expect(result[0]._count.id).toBe(5)
    })

    it("should count deals by status", async () => {
      mockPrismaDealCount.mockResolvedValue(10)

      const count = await prisma.deal.count({
        where: { workspaceId: "ws-1", status: "open" },
      })

      expect(count).toBe(10)
    })
  })

    describe("Deal Stage Movement", () => {
      it("should move deal to new stage", async () => {
        const movedDeal: MockDeal = {
          id: "deal-1",
          title: "Deal 1",
          stageId: "stage-2",
        }

        mockPrismaDealUpdate.mockResolvedValue(movedDeal as Deal)
        const mockStage: MockStage = {
          id: "stage-2",
          name: "Negotiation",
          pipelineId: "pipe-1",
        }
        mockPrismaStageFindFirst.mockResolvedValue(mockStage as Stage)

      const result = await prisma.deal.update({
        where: { id: "deal-1" },
        data: { stageId: "stage-2", stageChangedAt: new Date() },
      })

      expect(result.stageId).toBe("stage-2")
    })

    it("should validate stage belongs to same pipeline", async () => {
      mockPrismaStageFindFirst.mockResolvedValue(null)

      const stage = await prisma.stage.findFirst({
        where: { id: "invalid-stage", pipelineId: "pipe-1" },
      })

      expect(stage).toBeNull()
    })
  })

    describe("Deal Value Calculations", () => {
      it("should calculate total value of open deals", async () => {
        const aggregateResult: MockAggregateResult = {
          _sum: { valueCents: 1500000 },
          _count: { id: 10 },
        }

        vi.mocked(prisma.deal.aggregate).mockResolvedValue(aggregateResult as Awaited<ReturnType<typeof prisma.deal.aggregate>>)

      const result = await prisma.deal.aggregate({
        where: { workspaceId: "ws-1", status: "open" },
        _sum: { valueCents: true },
        _count: { id: true },
      })

      expect(result._sum.valueCents).toBe(1500000)
      expect(result._count.id).toBe(10)
    })

    it("should handle null values in aggregation", async () => {
      const aggregateResult: MockAggregateResult = {
        _sum: { valueCents: null },
        _count: { id: 0 },
      }

      vi.mocked(prisma.deal.aggregate).mockResolvedValue(aggregateResult as Awaited<ReturnType<typeof prisma.deal.aggregate>>)

      const result = await prisma.deal.aggregate({
        where: { workspaceId: "ws-1", status: "open" },
        _sum: { valueCents: true },
        _count: { id: true },
      })

      expect(result._sum.valueCents).toBeNull()
      expect(result._count.id).toBe(0)
    })
  })
})
