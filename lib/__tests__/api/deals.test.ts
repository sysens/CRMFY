import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/server/db', () => ({
  prisma: {
    deal: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      count: vi.fn(),
    },
    pipeline: {
      findFirst: vi.fn(),
    },
    stage: {
      findMany: vi.fn(),
    },
  },
}))

vi.mock('@/lib/server/auth', () => ({
  getAuth: vi.fn(),
}))

vi.mock('@/lib/server/csrf', () => ({
  validateCsrfToken: vi.fn(() => true),
  isMutatingMethod: vi.fn((method) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)),
}))

describe('Deals API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('GET /api/deals', () => {
    it('should return deals list when authenticated', async () => {
      const { getAuth } = await import('@/lib/server/auth')
      const { prisma } = await import('@/lib/server/db')

      vi.mocked(getAuth).mockResolvedValue({
        user: { id: 'user-1' },
        workspace: { id: 'ws-1' },
        membership: { role: 'ADMIN', workspaceId: 'ws-1' },
        session: { id: 'sess-1' },
      } as any)

      vi.mocked(prisma.deal.findMany).mockResolvedValue([
        { id: 'd1', title: 'Deal 1', value: 1000 },
      ] as any)
      vi.mocked(prisma.deal.count).mockResolvedValue(1)

      const req = new NextRequest('http://localhost:3000/api/deals')
      const { GET } = await import('@/app/api/deals/route')
      const response = await GET(req)

      expect(response.status).toBe(200)
    })
  })

  describe('POST /api/deals', () => {
    it('should create deal with valid data', async () => {
      const { getAuth } = await import('@/lib/server/auth')
      const { prisma } = await import('@/lib/server/db')

      vi.mocked(getAuth).mockResolvedValue({
        user: { id: 'user-1' },
        workspace: { id: 'ws-1' },
        membership: { role: 'ADMIN' },
        session: { id: 'sess-1' },
      } as any)

      vi.mocked(prisma.deal.create).mockResolvedValue({
        id: 'new-deal',
        title: 'New Deal',
        value: 5000,
      } as any)

      const req = new NextRequest('http://localhost:3000/api/deals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'token' },
        body: JSON.stringify({
          title: 'New Deal',
          value: 5000,
          pipelineId: 'pipe-1',
          stageId: 'stage-1',
        }),
      })

      const { POST } = await import('@/app/api/deals/route')
      const response = await POST(req)

      expect([200, 201]).toContain(response.status)
    })
  })

  describe('GET /api/deals/kanban', () => {
    it('should return kanban board data', async () => {
      const { getAuth } = await import('@/lib/server/auth')
      const { prisma } = await import('@/lib/server/db')

      vi.mocked(getAuth).mockResolvedValue({
        user: { id: 'user-1' },
        workspace: { id: 'ws-1' },
        membership: { role: 'MANAGER' },
        session: { id: 'sess-1' },
      } as any)

      vi.mocked(prisma.pipeline.findFirst).mockResolvedValue({
        id: 'pipe-1',
        name: 'Sales',
        stages: [{ id: 's1', name: 'Lead' }],
      } as any)

      vi.mocked(prisma.deal.findMany).mockResolvedValue([])

      const req = new NextRequest('http://localhost:3000/api/deals/kanban')
      const { GET } = await import('@/app/api/deals/kanban/route')
      const response = await GET(req)

      expect(response.status).toBe(200)
    })
  })
})
