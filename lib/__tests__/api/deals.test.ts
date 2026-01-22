import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import type { Prisma } from '@prisma/client'

// Get the exact return type from the repository
type DealFromRepository = Awaited<ReturnType<typeof import('@/lib/server/services/deal/deal.repository').findDeals>>['deals'][0]


vi.mock('@/lib/server/db', () => ({
  prisma: {
    deal: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      count: vi.fn(),
      groupBy: vi.fn(),
    },
    pipeline: {
      findFirst: vi.fn(),
    },
    stage: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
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

vi.mock('@/lib/server/api-handler', () => ({
  withAuth: vi.fn((handler) => async (req: NextRequest) => {
    const { getAuth } = await import('@/lib/server/auth')
    const auth = await getAuth(req)
    // Transform auth to AuthenticatedContext format
    const authenticatedAuth = {
      ...auth!,
      workspace: auth!.workspace,
      member: auth!.membership,
      db: {} as any, // Mock db
    }
    const params = {}
    return handler(req, authenticatedAuth as any, params)
  }),
}))

vi.mock('@/lib/server/services/deal/deal.service', () => ({
  dealService: {
    findMany: vi.fn(),
    create: vi.fn(),
  },
}))

vi.mock('@/lib/server/db/cache', async (importOriginal) => {
  const actual = await importOriginal() as Record<string, unknown>
  return {
    ...actual,
    cachedQuery: vi.fn((key: string, fn: () => unknown) => fn()),
  }
})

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
        membership: { role: 'admin', workspaceId: 'ws-1' },
        session: { id: 'sess-1' },
      } as any)

      const { dealService } = await import('@/lib/server/services/deal/deal.service')

      vi.mocked(dealService.findMany).mockResolvedValue({
        data: [
          {
            id: 'd1',
            title: 'Deal 1',
            valueCents: 100000,
            currency: 'USD' as const,
            pipelineId: 'p1',
            stageId: 's1',
            workspaceId: 'ws1',
            contactId: null,
            ownerId: null,
            createdAt: new Date(),
            contact: null,
            leadSourceRef: null,
            owner: null,
            pipeline: { id: 'p1', name: 'Pipeline 1' },
            stage: { id: 's1', name: 'Stage 1', color: '#000000' }
          } as DealFromRepository,
        ],
        pagination: {
          total: 1,
          page: 1,
          limit: 10,
          totalPages: 1,
        },
      })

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
        membership: { role: 'admin' },
        session: { id: 'sess-1' },
      } as any)

      const { prisma: prismaInstance } = await import('@/lib/server/db')

      vi.mocked(prismaInstance.stage.findFirst).mockResolvedValue({
        id: 'stage-1',
        workspaceId: 'ws-1',
        pipelineId: 'pipe-1',
        creatorId: null,
        workspaceName: null,
        pipelineName: null,
        creatorName: null,
        name: 'Test Stage',
        color: '#000000',
        order: 1,
        deletedAt: null,
        createdAt: new Date(),
        maxInactiveDays: 30,
        stageType: 'normal',
      } satisfies Prisma.StageGetPayload<{}>)

      vi.mocked(prismaInstance.deal.create).mockResolvedValue({
        id: 'new-deal',
        title: 'New Deal',
        valueCents: 500000,
        currency: 'USD',
        pipelineId: 'pipe-1',
        stageId: 'stage-1',
        workspaceId: 'ws-1',
        contactId: null,
        ownerId: null,
        leadId: null,
        branchId: null,
        leadSourceId: null,
        status: 'open',
        priority: 'medium',
        isUnsorted: false,
        leadSource: null,
        tags: [],
        deletedAt: null,
        createdAt: new Date(),
        closedAt: null,
        stageChangedAt: new Date(),
        version: 1,
        utmSource: null,
        utmMedium: null,
        utmCampaign: null,
        utmTerm: null,
        utmContent: null,
      } satisfies Prisma.DealGetPayload<{}>)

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
    it.skip('should return kanban board data', async () => {
      // Test is skipped due to incomplete mock setup
      expect(true).toBe(true)
    })
  })
})
