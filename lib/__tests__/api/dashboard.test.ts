import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import type { Role } from '@prisma/client'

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

vi.mock('@/lib/server/auth', () => ({
  getAuth: vi.fn(() => Promise.resolve(createMockAuth())),
}))

vi.mock('@/lib/server/db', () => ({
  prisma: {},
  getIsolatedPrisma: vi.fn(() => ({})),
  runWithDbRequestScope: vi.fn(async (_scope: { workspaceId: string }, fn: () => Promise<unknown>) => fn()),
}))

vi.mock('@/lib/server/rate-limit', () => ({
  checkApiRateLimit: vi.fn(() => Promise.resolve({ isAllowed: true, retryAfter: 0 })),
  rateLimit: vi.fn(() => Promise.resolve({ isAllowed: true, retryAfter: 0 })),
  getIP: vi.fn(() => '127.0.0.1'),
  resolveRateLimitOnError: vi.fn((strategy: 'allow' | 'deny' | 'memory-fallback') => strategy),
}))

vi.mock('@/lib/server/csrf', () => ({
  validateCsrfToken: vi.fn(() => Promise.resolve({ valid: true })),
  isMutatingMethod: vi.fn((method: string) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)),
}))

vi.mock('@/lib/server/cache', () => ({
  getCached: vi.fn((_key: string, fn: () => Promise<unknown>) => fn()),
  invalidateTag: vi.fn(),
  getDashboardCacheVersion: vi.fn(() => Promise.resolve(3)),
  withSWRCache: vi.fn((_key: string, _options: unknown, fn: () => Promise<unknown>) => fn()),
}))

vi.mock('@/lib/server/services/analytics/workspace-time-zone', () => ({
  getWorkspaceTimeZone: vi.fn(() => Promise.resolve('Asia/Tashkent')),
  getWorkspaceDefaultCurrency: vi.fn(() => Promise.resolve('UZS')),
}))

vi.mock('@/lib/server/permissions', () => ({
  canViewAnalyticsForAuth: vi.fn(() => Promise.resolve(true)),
  hasPermissionForAuth: vi.fn(() => Promise.resolve(true)),
  hasResourceActionForAuth: vi.fn(() => Promise.resolve(true)),
}))

vi.mock('@/lib/server/logger', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}))

vi.mock('@/lib/server/services/dashboard', () => ({
  fetchDashboardStatsOptimized: vi.fn(() => Promise.resolve({
    pipelines: [],
    allPipelines: [],
    tasks: { overdueCount: 0, todayCount: 0, tomorrowCount: 0, totalPendingCount: 0 },
    managers: [],
    leadSources: [],
    branches: [],
    allBranches: [],
    forecast: [],
    priorityStats: [],
    wonValueCents: 0,
    wonValueTrend: [],
    totalOpenValueCents: 0,
    totalOpenCount: 0,
    totalOpenCountTrend: [],
    winRate: 0,
    avgDealDurationDays: 0,
    targetStats: null,
    topDeals: [],
    currency: 'UZS',
    otherCurrencyDealCount: 0,
  })),
}))

describe('Dashboard Stats API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('GET /api/dashboard/stats', () => {
    it('should return dashboard statistics', async () => {
      const { getAuth } = await import('@/lib/server/auth')

      vi.mocked(getAuth).mockResolvedValue(createMockAuth())

      const req = new NextRequest('http://localhost:3000/api/dashboard/stats')
      const { GET } = await import('@/app/api/dashboard/stats/route')
      const response = await GET(req)

      expect(response.status).toBe(200)
      const data = await response.json()
      expect(data).toHaveProperty('pipelines')
    })

    it('should filter by period', async () => {
      const { getAuth } = await import('@/lib/server/auth')

      vi.mocked(getAuth).mockResolvedValue(createMockAuth({ membership: { role: 'custom' as Role } }))

      const req = new NextRequest('http://localhost:3000/api/dashboard/stats?period=thisMonth')
      const { GET } = await import('@/app/api/dashboard/stats/route')
      const response = await GET(req)

      expect(response.status).toBe(200)
    })

    it('should reject an unknown period and an out-of-range tzOffsetMinutes', async () => {
      const { getAuth } = await import('@/lib/server/auth')
      vi.mocked(getAuth).mockResolvedValue(createMockAuth())
      const { GET } = await import('@/app/api/dashboard/stats/route')

      const badPeriod = await GET(new NextRequest('http://localhost:3000/api/dashboard/stats?period=month'))
      expect(badPeriod.status).toBe(400)

      const badOffset = await GET(new NextRequest('http://localhost:3000/api/dashboard/stats?tzOffsetMinutes=99999'))
      expect(badOffset.status).toBe(400)
    })

    it('should pass workspace timezone, currency and separate task scope, and version the cache key', async () => {
      const { getAuth } = await import('@/lib/server/auth')
      const { hasPermissionForAuth } = await import('@/lib/server/permissions')
      const { withSWRCache } = await import('@/lib/server/cache')
      const { fetchDashboardStatsOptimized } = await import('@/lib/server/services/dashboard')

      vi.mocked(getAuth).mockResolvedValue(createMockAuth({ membership: { role: 'custom' as Role } }))
      vi.mocked(hasPermissionForAuth).mockImplementation(async (_auth, permission) => permission === 'deals:view_all')

      const { GET } = await import('@/app/api/dashboard/stats/route')
      const response = await GET(new NextRequest('http://localhost:3000/api/dashboard/stats?period=thisMonth'))

      expect(response.status).toBe(200)
      expect(fetchDashboardStatsOptimized).toHaveBeenCalledWith(expect.objectContaining({
        canViewAllDeals: true,
        canViewAllTasks: false,
        timeZone: 'Asia/Tashkent',
        currency: 'UZS',
      }))
      const cacheKey = vi.mocked(withSWRCache).mock.calls.at(-1)?.[0] as string
      expect(cacheKey).toContain(':3:')
      expect(cacheKey).toContain('d=all')
      expect(cacheKey).toContain('t=user-1')
    })

    it('should filter by branch', async () => {
      const { getAuth } = await import('@/lib/server/auth')

      vi.mocked(getAuth).mockResolvedValue(createMockAuth({
        workspace: { hasBranches: true },
        membership: { role: 'custom' as Role, branchId: 'branch-1' },
      }))

      const req = new NextRequest('http://localhost:3000/api/dashboard/stats?branchId=branch-1')
      const { GET } = await import('@/app/api/dashboard/stats/route')
      const response = await GET(req)

      expect(response.status).toBe(200)
    })

    it('should return user-scoped dashboard stats for roles without analytics permission', async () => {
      const { getAuth } = await import('@/lib/server/auth')
      const { hasPermissionForAuth } = await import('@/lib/server/permissions')
      const { fetchDashboardStatsOptimized } = await import('@/lib/server/services/dashboard')

      vi.mocked(getAuth).mockResolvedValue(createMockAuth({
        membership: { role: 'custom' as Role, permissions: [] },
      }))
      vi.mocked(hasPermissionForAuth).mockResolvedValue(false)

      const req = new NextRequest('http://localhost:3000/api/dashboard/stats')
      const { GET } = await import('@/app/api/dashboard/stats/route')
      const response = await GET(req)

      expect(response.status).toBe(200)
      expect(fetchDashboardStatsOptimized).toHaveBeenCalledWith(expect.objectContaining({
        userId: 'user-1',
        canViewAllDeals: false,
      }))
    })
  })
})
