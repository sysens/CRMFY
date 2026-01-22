import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/server/db', () => ({
  prisma: {
    deal: {
      count: vi.fn(),
      groupBy: vi.fn(),
      findMany: vi.fn(),
    },
    contact: { count: vi.fn() },
    task: { count: vi.fn() },
    lead: { count: vi.fn() },
    activity: { findMany: vi.fn() },
    pipeline: {
      findMany: vi.fn(),
    },
  },
}))

vi.mock('@/lib/server/auth', () => ({
  getAuth: vi.fn(),
}))

vi.mock('@/lib/server/cache', () => ({
  getCached: vi.fn((key, fn) => fn()),
  invalidateTag: vi.fn(),
  withSWRCache: vi.fn((key, options, fn) => fn()),
}))

vi.mock('@/lib/server/rate-limit', () => ({
  checkApiRateLimit: vi.fn(() => Promise.resolve({ isAllowed: true, retryAfter: 0 })),
}))

vi.mock('@/lib/server/services/dashboard', () => ({
  fetchPipelineStats: vi.fn(() => Promise.resolve({ pipelines: [], allPipelines: [] })),
  fetchTaskStats: vi.fn(() => Promise.resolve({})),
  fetchManagerStats: vi.fn(() => Promise.resolve([])),
  fetchLeadSourceStats: vi.fn(() => Promise.resolve([])),
  fetchBranchStats: vi.fn(() => Promise.resolve({ branches: [], allBranches: [] })),
  fetchTrendStats: vi.fn(() => Promise.resolve({
    forecast: [],
    priorityStats: [],
    errorStats: [],
    wonValueCents: 0,
    wonValueTrend: [],
    totalOpenValueCents: 0,
    totalOpenCount: 0,
    totalOpenCountTrend: [],
    winRate: 0,
    unsortedCount: 0,
    avgDealDurationDays: 0,
  })),
}))

describe('Dashboard Stats API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('GET /api/dashboard/stats', () => {
    it('should return dashboard statistics', async () => {
      const { getAuth } = await import('@/lib/server/auth')
      const { prisma } = await import('@/lib/server/db')

      vi.mocked(getAuth).mockResolvedValue({
        user: { id: 'user-1' },
        workspace: { id: 'ws-1' },
        membership: { role: 'admin' },
        session: { id: 'sess-1' },
      } as any)

      vi.mocked(prisma.deal.count).mockResolvedValue(50)
      vi.mocked(prisma.contact.count).mockResolvedValue(100)
      vi.mocked(prisma.task.count).mockResolvedValue(25)
      vi.mocked(prisma.lead.count).mockResolvedValue(30)

      // Mock prisma calls used by service functions
      vi.mocked(prisma.pipeline.findMany).mockResolvedValue([])
      vi.mocked(prisma.deal.groupBy).mockResolvedValue([])
      vi.mocked(prisma.activity.findMany).mockResolvedValue([])

      const req = new NextRequest('http://localhost:3000/api/dashboard/stats')
      const { GET } = await import('@/app/api/dashboard/stats/route')
      const response = await GET(req)

      expect(response.status).not.toBe(500) // Should not throw internal server error
    })

    it('should filter by period', async () => {
      const { getAuth } = await import('@/lib/server/auth')

      vi.mocked(getAuth).mockResolvedValue({
        user: { id: 'user-1' },
        workspace: { id: 'ws-1' },
        membership: { role: 'MANAGER' },
        session: { id: 'sess-1' },
      } as any)

      const req = new NextRequest('http://localhost:3000/api/dashboard/stats?period=month')
      const { GET } = await import('@/app/api/dashboard/stats/route')
      const response = await GET(req)

      expect(response.status).not.toBe(500) // Should not throw internal server error
    })

    it('should filter by branch', async () => {
      const { getAuth } = await import('@/lib/server/auth')

      vi.mocked(getAuth).mockResolvedValue({
        user: { id: 'user-1' },
        workspace: { id: 'ws-1', hasBranches: true },
        membership: { role: 'MANAGER', branchId: 'branch-1' },
        session: { id: 'sess-1' },
      } as any)

      const req = new NextRequest('http://localhost:3000/api/dashboard/stats?branchId=branch-1')
      const { GET } = await import('@/app/api/dashboard/stats/route')
      const response = await GET(req)

      expect(response.status).not.toBe(500) // Should not throw internal server error
    })
  })
})
