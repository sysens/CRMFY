import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import type { Prisma, Role } from '@prisma/client'

// Get the exact return type from the repository
type DealFromRepository = Awaited<ReturnType<typeof import('@/lib/server/services/deal/deal.repository').findDeals>>['deals'][0]
type KanbanDealFromService = Awaited<ReturnType<typeof import('@/lib/server/services/deal/deal.service').dealService.getKanbanBoard>>['columns'][number]['deals'][number]

const createMockKanbanDeal = (
  overrides: Partial<KanbanDealFromService>
): KanbanDealFromService => ({
  id: 'deal-1',
  title: 'Deal',
  valueCents: 0,
  currency: 'USD',
  serviceTypeId: null,
  universityId: null,
  facultyId: null,
  programId: null,
  stageId: 's1',
  closedAt: null,
  createdAt: new Date('2026-03-09T10:00:00.000Z'),
  stageChangedAt: new Date('2026-03-09T10:00:00.000Z'),
  tags: [],
  contact: null,
  owner: null,
  stage: { id: 's1', name: 'New', color: '#3b82f6', pipelineId: 'p1' },
  serviceType: null,
  university: null,
  faculty: null,
  program: null,
  status: 'open',
  boardOrder: 0,
  _count: { crmDocuments: 0 },
  totalTaskCount: 0,
  completedTaskCount: 0,
  overdueTaskCount: 0,
  mentionCount: 0,
  crmDocumentsCount: 0,
  ...overrides,
})

// Full mock auth context helper
const createMockAuth = (overrides: Partial<{
  user: Partial<{ id: string; email: string; name: string | null; avatarUrl: string | null; isAdmin: boolean; createdAt: Date }>;
  workspace: Partial<{ id: string; name: string; hasBranches: boolean; autoAssignLeads: boolean; structureMode: "FLAT" | "DEPARTMENT_ONLY" | "BRANCH_DEPARTMENT" | "CUSTOM"; createdAt: Date }>;
  membership: Partial<{ workspaceId: string; userId: string; role: Role; branchId: string | null; departmentId: string | null; orgUnitId: string | null; permissions: string[] }>;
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
    structureMode: 'FLAT' as const,
    createdAt: new Date(),
    ...overrides.workspace,
  },
  membership: {
    workspaceId: 'ws-1',
    userId: 'user-1',
    role: 'admin' as Role,
    branchId: null,
    departmentId: null,
    orgUnitId: 'org-root',
    permissions: [],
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
    workspaceMember: {
      findUnique: vi.fn(),
    },
    contact: {
      findFirst: vi.fn(),
      create: vi.fn(),
    },
  },
  getIsolatedPrisma: vi.fn(() => ({})),
  runWithDbRequestScope: vi.fn(async (_scope: { workspaceId: string }, fn: () => Promise<unknown>) => fn()),
}))

vi.mock('@/lib/server/auth', () => ({
  getAuth: vi.fn(() => Promise.resolve(createMockAuth())),
}))

vi.mock('@/lib/server/csrf', () => ({
  validateCsrfToken: vi.fn(() => Promise.resolve({ valid: true })),
  isMutatingMethod: vi.fn((method: string) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)),
}))

vi.mock('@/lib/server/rate-limit', () => ({
  rateLimit: vi.fn(() => Promise.resolve({ isAllowed: true, retryAfter: 0 })),
  getIP: vi.fn(() => '127.0.0.1'),
  resolveRateLimitOnError: vi.fn((strategy: 'allow' | 'deny' | 'memory-fallback') => strategy),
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
  hasPermissionForAuth: vi.fn(() => Promise.resolve(true)),
  hasResourceActionForAuth: vi.fn(() => Promise.resolve(true)),
}))

vi.mock('@/lib/server/responses', () => ({
  forbidden: vi.fn(() => new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 })),
  badRequest: vi.fn((msg: string) => new Response(JSON.stringify({ error: msg }), { status: 400 })),
  jsonSuccess: vi.fn((data: unknown) => new Response(JSON.stringify(data), { status: 200 })),
  handleApiError: vi.fn((error: unknown) => new Response(JSON.stringify({ error: String(error) }), { status: 500 })),
}))

vi.mock('@/lib/server/services/deal/deal.service', () => ({
  dealService: {
    findMany: vi.fn(),
    create: vi.fn(),
    getKanbanBoard: vi.fn(),
  },
}))

vi.mock('@/lib/server/services/deal-management.service', () => ({
  dealManagementService: {
    createDeal: vi.fn(),
  },
}))

vi.mock('@/lib/server/services/stage/stage.service', () => ({
  stageService: {
    repairDeletedStageReferences: vi.fn(() => Promise.resolve({ movedDealIds: [], affectedPipelineIds: [] })),
  },
}))

vi.mock('@/lib/server/entity-preferences', () => ({
  resolveServiceTypeContext: vi.fn(() =>
    Promise.resolve({
      id: 'service-type-1',
      key: 'general',
      name: 'General',
    })
  ),
  resolveEducationPreference: vi.fn(() =>
    Promise.resolve({
      universityId: null,
      facultyId: null,
      programId: null,
    })
  ),
  getEntityPreferenceErrorMessage: vi.fn(() => 'Invalid entity preference input'),
}))

vi.mock('@/lib/server/db/cache', () => ({
  cachedQuery: vi.fn((_key: string, fn: () => Promise<unknown>) => fn()),
  CACHE_STRATEGIES: { deals: { ttl: 300 } },
  getCacheKey: vi.fn((...args: string[]) => args.join(':')),
}))

vi.mock('@/lib/server/cache', () => ({
  invalidateDealCache: vi.fn(() => Promise.resolve()),
}))

vi.mock('@/lib/server/custom-fields', () => ({
  assertRequiredCustomFields: vi.fn(() => Promise.resolve()),
  getCustomFieldValidationMessage: vi.fn(() => 'Custom field validation failed'),
  upsertCustomFieldValues: vi.fn(() => Promise.resolve()),
}))

vi.mock('@/lib/server/events', () => ({
  recordTimelineEvent: vi.fn(() => Promise.resolve()),
  emitEvent: vi.fn(() => Promise.resolve()),
}))

vi.mock('@/lib/server/serialization', () => ({
  serializeEntityWithCustomFields: vi.fn(() => Promise.resolve({ id: 'new-deal', title: 'New Deal' })),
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
      const { dealManagementService } = await import('@/lib/server/services/deal-management.service')

      vi.mocked(getAuth).mockResolvedValue(createMockAuth())

      vi.mocked(dealManagementService.createDeal).mockResolvedValue({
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
        serviceTypeId: null,
        universityId: null,
        facultyId: null,
        programId: null,
        leadSourceId: null,
        status: 'open',
        priority: 'medium',
        leadSource: null,
        tags: [],
        deletedAt: null,
        createdAt: new Date(),
        closedAt: null,
        stageChangedAt: new Date(),
        version: 1,
        boardOrder: 0,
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
          valueCents: 500000,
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
      const { dealService } = await import('@/lib/server/services/deal/deal.service')

      vi.mocked(getAuth).mockResolvedValue(createMockAuth())
      vi.mocked(dealService.getKanbanBoard).mockResolvedValue({
        columns: [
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
            deals: [],
            totalDeals: 0,
            totalValue: 0,
            totalsByCurrency: {},
            hasMore: false,
            nextCursor: null,
          },
        ],
        hasMore: false,
        nextCursor: null,
      })

      const req = new NextRequest('http://localhost:3000/api/deals/kanban')
      const { GET } = await import('@/app/api/deals/kanban/route')
      const response = await GET(req)

      expect(response.status).toBe(200)
      const data = await response.json()
      expect(data).toHaveProperty('columns')
      expect(Array.isArray(data.columns)).toBe(true)
    })

    it('should preserve dashboard period filters in kanban response', async () => {
      const { getAuth } = await import('@/lib/server/auth')
      const { dealService } = await import('@/lib/server/services/deal/deal.service')

      vi.mocked(getAuth).mockResolvedValue(createMockAuth())
      vi.mocked(dealService.getKanbanBoard).mockResolvedValue({
        columns: [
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
            deals: [
              createMockKanbanDeal({
                id: 'deal-old',
                createdAt: new Date('2026-02-01T10:00:00.000Z'),
                valueCents: 1000,
              }),
              createMockKanbanDeal({
                id: 'deal-new',
                createdAt: new Date('2026-03-09T10:00:00.000Z'),
                valueCents: 2000,
              }),
            ],
            totalDeals: 2,
            totalValue: 3000,
            totalsByCurrency: { USD: 3000 },
            hasMore: false,
            nextCursor: null,
          },
        ],
        hasMore: false,
        nextCursor: null,
      })

      const req = new NextRequest('http://localhost:3000/api/deals/kanban?period=custom&startDate=2026-03-09&endDate=2026-03-09&tzOffsetMinutes=0')
      const { GET } = await import('@/app/api/deals/kanban/route')
      const response = await GET(req)

      expect(response.status).toBe(200)
      // Sana filtri endi DB darajasida qo'llanadi (ustun sanog'i/summasi ham shu filtr bilan)
      const call = vi.mocked(dealService.getKanbanBoard).mock.calls[0]?.[0]
      expect(call?.dateRange?.field).toBe('createdAt')
      expect(call?.dateRange?.start).toBeInstanceOf(Date)
      expect(call?.dateRange?.end).toBeInstanceOf(Date)
      expect(call?.dateRange && call.dateRange.start <= new Date('2026-03-09T10:00:00.000Z')).toBe(true)
      expect(call?.dateRange && call.dateRange.end >= new Date('2026-03-09T10:00:00.000Z')).toBe(true)
      expect(call?.showClosed).toBe(false)
    })

    it('should pass showClosed and per-column cursor to the service', async () => {
      const { getAuth } = await import('@/lib/server/auth')
      const { dealService } = await import('@/lib/server/services/deal/deal.service')

      const { prisma } = await import('@/lib/server/db')

      vi.mocked(getAuth).mockResolvedValue(createMockAuth())
      vi.mocked(prisma.stage.findFirst).mockResolvedValue({
        id: 's1',
        pipelineId: 'p1',
        pipeline: { id: 'p1', departmentId: null, orgUnitId: null },
      } as never)
      vi.mocked(dealService.getKanbanBoard).mockResolvedValue({ columns: [], hasMore: false, nextCursor: null })

      const req = new NextRequest('http://localhost:3000/api/deals/kanban?showClosed=true&stageId=s1&cursor=deal-50&limit=20')
      const { GET } = await import('@/app/api/deals/kanban/route')
      const response = await GET(req)

      expect(response.status).toBe(200)
      const call = vi.mocked(dealService.getKanbanBoard).mock.calls[0]?.[0]
      expect(call).toMatchObject({ showClosed: true, stageId: 's1', cursor: 'deal-50', limit: 20 })
    })

    it('should reject cursor without stageId', async () => {
      const { getAuth } = await import('@/lib/server/auth')
      vi.mocked(getAuth).mockResolvedValue(createMockAuth())

      const req = new NextRequest('http://localhost:3000/api/deals/kanban?cursor=deal-50')
      const { GET } = await import('@/app/api/deals/kanban/route')
      const response = await GET(req)

      expect(response.status).toBe(400)
    })
  })
})
