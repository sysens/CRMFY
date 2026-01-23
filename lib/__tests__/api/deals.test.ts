import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import type { Prisma, Role } from '@prisma/client'

// Get the exact return type from the repository
type DealFromRepository = Awaited<ReturnType<typeof import('@/lib/server/services/deal/deal.repository').findDeals>>['deals'][0]

// Full mock auth context helper
const createMockAuth = (overrides: Partial<{
  user: Partial<{ id: string; email: string; name: string | null; avatarUrl: string | null; isAdmin: boolean; createdAt: Date }>;
  workspace: Partial<{ id: string; name: string; hasBranches: boolean; autoAssignLeads: boolean; createdAt: Date }>;
  membership: Partial<{ workspaceId: string; userId: string; role: Role; branchId: string | null }>;
  session: Partial<{ id: string; userId: string; workspaceId: string | null; ipAddress: string; userAgent: string; expiresAt: Date }>;
}> = {}) => ({
  user: {
    id: 'user-1',
    email: 'test@example.com',
    name: 'Test User',
    avatarUrl: null,
    isAdmin: false,
    createdAt: new Date(),
    ...overrides.user,
  },
  workspace: {
    id: 'ws-1',
    name: 'Test Workspace',
    hasBranches: false,
    autoAssignLeads: false,
    createdAt: new Date(),
    ...overrides.workspace,
  },
  membership: {
    workspaceId: 'ws-1',
    userId: 'user-1',
    role: 'admin' as Role,
    branchId: null,
    ...overrides.membership,
  },
  session: {
    id: 'sess-1',
    userId: 'user-1',
    workspaceId: 'ws-1',
    ipAddress: '127.0.0.1',
    userAgent: 'test-agent',
    expiresAt: new Date(Date.now() + 86400000),
    ...overrides.session,
  },
})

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
  getIsolatedPrisma: vi.fn(() => ({})),
}))

vi.mock('@/lib/server/auth', () => ({
  getAuth: vi.fn(() => Promise.resolve(createMockAuth())),
}))

vi.mock('@/lib/server/csrf', () => ({
  validateCsrfToken: vi.fn(() => true),
  isMutatingMethod: vi.fn((method: string) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)),
}))

vi.mock('@/lib/server/rate-limit', () => ({
  rateLimit: vi.fn(() => Promise.resolve({ isAllowed: true, retryAfter: 0 })),
  getIP: vi.fn(() => '127.0.0.1'),
}))

vi.mock('@/lib/server/logger', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}))

vi.mock('@/lib/server/permissions', () => ({
  hasPermission: vi.fn(() => true),
}))

vi.mock('@/lib/server/responses', () => ({
  forbidden: vi.fn(() => new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 })),
  badRequest: vi.fn((msg: string) => new Response(JSON.stringify({ error: msg }), { status: 400 })),
  jsonSuccess: vi.fn((data: unknown) => new Response(JSON.stringify(data), { status: 200 })),
}))

vi.mock('@/lib/server/services/deal/deal.service', () => ({
  dealService: {
    findMany: vi.fn(),
    create: vi.fn(),
  },
}))

vi.mock('@/lib/server/db/cache', () => ({
  cachedQuery: vi.fn((_key: string, fn: () => Promise<unknown>) => fn()),
  CACHE_STRATEGIES: { deals: { ttl: 300 } },
  getCacheKey: vi.fn((...args: string[]) => args.join(':')),
}))

describe('Deals API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('GET /api/deals', () => {
    it('should return deals list when authenticated', async () => {
      const { getAuth } = await import('@/lib/server/auth')

      vi.mocked(getAuth).mockResolvedValue(createMockAuth())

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
          nextCursor: null,
          hasMore: false,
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

      vi.mocked(getAuth).mockResolvedValue(createMockAuth())

      vi.mocked(prisma.stage.findFirst).mockResolvedValue({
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

      vi.mocked(prisma.deal.create).mockResolvedValue({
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
    it('should return kanban board data', async () => {
      const { getAuth } = await import('@/lib/server/auth')
      const { prisma } = await import('@/lib/server/db')

      vi.mocked(getAuth).mockResolvedValue(createMockAuth())

      // Mock stages
      vi.mocked(prisma.stage.findMany).mockResolvedValue([
        {
          id: 's1',
          name: 'New',
          color: '#3b82f6',
          order: 1,
          pipelineId: 'p1',
          stageType: 'normal',
          workspaceId: 'ws-1',
          deletedAt: null,
          createdAt: new Date(),
          creatorId: null,
          workspaceName: null,
          pipelineName: null,
          creatorName: null,
          maxInactiveDays: 30,
        },
        {
          id: 's2',
          name: 'Qualified',
          color: '#10b981',
          order: 2,
          pipelineId: 'p1',
          stageType: 'normal',
          workspaceId: 'ws-1',
          deletedAt: null,
          createdAt: new Date(),
          creatorId: null,
          workspaceName: null,
          pipelineName: null,
          creatorName: null,
          maxInactiveDays: 30,
        },
      ] satisfies Prisma.StageGetPayload<{}>[])

      // Mock deals
      vi.mocked(prisma.deal.findMany).mockResolvedValue([
        {
          id: 'd1',
          title: 'Deal 1',
          valueCents: 100000,
          currency: 'USD',
          stageId: 's1',
          closedAt: null,
          createdAt: new Date(),
          stageChangedAt: new Date(),
          tags: [],
          workspaceId: 'ws-1',
          pipelineId: 'p1',
          contactId: null,
          ownerId: null,
          leadId: null,
          branchId: null,
          leadSourceId: null,
          status: 'open',
          priority: 'medium',
          isUnsorted: false,
          leadSource: null,
          deletedAt: null,
          version: 1,
          utmSource: null,
          utmMedium: null,
          utmCampaign: null,
          utmTerm: null,
          utmContent: null,
        },
      ] satisfies Prisma.DealGetPayload<{}>[])

      // Mock groupBy for aggregations - cast to vi.Mock for proper typing
      const groupByMock = prisma.deal.groupBy as unknown as ReturnType<typeof vi.fn>
      groupByMock.mockResolvedValue([
        { stageId: 's1', _count: { id: 1 }, _sum: { valueCents: 100000 } },
        { stageId: 's2', _count: { id: 0 }, _sum: { valueCents: null } },
      ])

      const req = new NextRequest('http://localhost:3000/api/deals/kanban')
      const { GET } = await import('@/app/api/deals/kanban/route')
      const response = await GET(req)

      expect(response.status).toBe(200)
      const data = await response.json()
      expect(data).toHaveProperty('columns')
      expect(Array.isArray(data.columns)).toBe(true)
    })
  })
})
