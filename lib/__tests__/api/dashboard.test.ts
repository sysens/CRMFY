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
  },
}))

vi.mock('@/lib/server/auth', () => ({
  getAuth: vi.fn(),
}))

vi.mock('@/lib/server/cache', () => ({
  getCached: vi.fn((key, fn) => fn()),
  invalidateTag: vi.fn(),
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
        membership: { role: 'ADMIN' },
        session: { id: 'sess-1' },
      } as any)

      vi.mocked(prisma.deal.count).mockResolvedValue(50)
      vi.mocked(prisma.contact.count).mockResolvedValue(100)
      vi.mocked(prisma.task.count).mockResolvedValue(25)
      vi.mocked(prisma.lead.count).mockResolvedValue(30)

      const req = new NextRequest('http://localhost:3000/api/dashboard/stats')
      const { GET } = await import('@/app/api/dashboard/stats/route')
      const response = await GET(req)

      expect(response.status).toBe(200)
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

      expect(response.status).toBe(200)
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

      expect(response.status).toBe(200)
    })
  })
})
