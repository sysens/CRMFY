import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'
import type { Role, Prisma, Stage } from '@prisma/client'

interface MockAuthContext {
  user: { id: string; name: string }
  workspace: { id: string; name: string; hasBranches?: boolean; autoAssignLeads?: boolean; structureMode?: "FLAT" | "DEPARTMENT_ONLY" | "BRANCH_DEPARTMENT" | "CUSTOM" }
  membership: { role: Role; departmentId?: string | null; branchId?: string | null; orgUnitId?: string | null; permissions?: string[] }
  session: { id: string }
}

interface MockStage {
  id: string
  name: string
  workspaceId: string
  deletedAt: Date | null
  order?: number
  color?: string
  pipelineId?: string
}

// Mock auth first
const mockAuth = {
  user: { id: 'user-1', name: 'Test User' },
  workspace: { id: 'ws-1', name: 'Test Workspace', hasBranches: false, autoAssignLeads: false, structureMode: 'FLAT' as const },
  membership: { role: 'admin' as Role, departmentId: null, branchId: null, orgUnitId: 'org-root', permissions: [] },
  session: { id: 'sess-1' },
}

vi.mock('@/lib/server/auth', () => ({
  getAuth: vi.fn(() => Promise.resolve(mockAuth)),
}))

const mockPipeline = {
  id: 'p1',
  name: 'Sales Pipeline',
  workspaceId: 'ws-1',
  deletedAt: null,
  createdAt: new Date(),
  stages: [
    { id: 's1', name: 'Lead', order: 0, color: '#000', pipelineId: 'p1', workspaceId: 'ws-1', deletedAt: null, createdAt: new Date(), creatorId: null, workspaceName: null, pipelineName: null, creatorName: null, maxInactiveDays: 30, stageType: 'normal' },
    { id: 's2', name: 'Qualified', order: 1, color: '#111', pipelineId: 'p1', workspaceId: 'ws-1', deletedAt: null, createdAt: new Date(), creatorId: null, workspaceName: null, pipelineName: null, creatorName: null, maxInactiveDays: 30, stageType: 'normal' },
  ]
}

vi.mock('@/lib/server/db', () => ({
  prisma: {
    pipeline: {
      findMany: vi.fn(() => Promise.resolve([mockPipeline])),
      findUnique: vi.fn(),
      create: vi.fn(() => Promise.resolve({ id: 'new-pipeline', name: 'New Pipeline', workspaceId: 'ws-1' })),
      update: vi.fn(),
    },
    stage: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
  },
  getIsolatedPrisma: vi.fn(() => ({})),
  runWithDbRequestScope: vi.fn(async (_scope: { workspaceId: string }, fn: () => Promise<unknown>) => fn()),
}))

vi.mock('@/lib/server/csrf', () => ({
  validateCsrfToken: vi.fn(() => Promise.resolve({ valid: true })),
  isMutatingMethod: vi.fn((method: string) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)),
}))

vi.mock('@/lib/server/permissions', () => ({
  hasResourceActionForAuth: vi.fn(() => Promise.resolve(true)),
}))

vi.mock('@/lib/server/pipeline-scope', () => ({
  canAccessPipelineScope: vi.fn(() => Promise.resolve(true)),
  ensurePipelineScope: vi.fn(() => Promise.resolve({ value: { id: 'p1', departmentId: null, orgUnitId: 'org-root' } })),
  ensureStageScope: vi.fn(() => Promise.resolve({ value: { id: 's1', pipelineId: 'p1', pipeline: { id: 'p1', departmentId: null, orgUnitId: 'org-root' } } })),
}))

vi.mock('@/lib/server/cache', () => ({
  withCache: vi.fn((_key: string, _ttl: number, fn: () => Promise<unknown>) => fn()),
  invalidateCache: vi.fn(),
  CACHE_TTL: { PIPELINES: 300 },
}))

vi.mock('@/lib/server/audit-logger', () => ({
  createAuditLog: vi.fn(),
  AuditAction: {
    CREATE: 'CREATE',
  },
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

vi.mock('@/lib/server/tenant', () => ({
  requireRole: vi.fn(),
}))

vi.mock('@/lib/server/services', () => ({
  pipelineService: {
    listWithDefault: vi.fn(() => Promise.resolve([mockPipeline])),
    getById: vi.fn(() => Promise.resolve({ ...mockPipeline, entityType: 'deals' })),
    update: vi.fn((_id: string, _workspaceId: string, data: object) => Promise.resolve({ ...mockPipeline, ...data })),
    countLeads: vi.fn(() => Promise.resolve(0)),
    departmentExists: vi.fn(() => Promise.resolve(true)),
    orgUnitExists: vi.fn(() => Promise.resolve(true)),
    buildScopeLookup: vi.fn(() => Promise.resolve({
      departmentNames: new Map(),
      orgUnitNames: new Map(),
    })),
    create: vi.fn(() => Promise.resolve({
      id: 'new-pipeline',
      name: 'New Pipeline',
      workspaceId: 'ws-1',
      departmentId: 'dep-1',
      orgUnitId: 'org-root',
      deletedAt: null,
      createdAt: new Date(),
    })),
  },
  stageService: {
    getById: vi.fn((id: string) => Promise.resolve({
      id,
      name: 'Original Stage',
      workspaceId: 'ws-1',
      color: '#000000',
      order: 1,
      stageType: 'normal',
      pipelineId: 'p1',
      deletedAt: null,
      createdAt: new Date(),
      creatorId: null,
      workspaceName: null,
      pipelineName: null,
      creatorName: null,
      maxInactiveDays: 30,
    })),
    update: vi.fn((id: string, _workspaceId: string, data: { name?: string; color?: string; order?: number; stageType?: string }) => Promise.resolve({
      id,
      name: data.name ?? 'Original Stage',
      workspaceId: 'ws-1',
      color: data.color ?? '#000000',
      order: data.order ?? 1,
      stageType: data.stageType ?? 'normal',
      pipelineId: 'p1',
      deletedAt: null,
      createdAt: new Date(),
      creatorId: null,
      workspaceName: null,
      pipelineName: null,
      creatorName: null,
      maxInactiveDays: 30,
    })),
    delete: vi.fn(() => Promise.resolve()),
  },
}))

// Full mock auth context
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

describe('Pipelines API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('GET /api/pipelines', () => {
    it('should return all pipelines', async () => {
      const { getAuth } = await import('@/lib/server/auth')
      const { prisma } = await import('@/lib/server/db')

      vi.mocked(getAuth).mockResolvedValue(createMockAuth())

      vi.mocked(prisma.pipeline.findMany).mockResolvedValue([mockPipeline] as Prisma.PipelineGetPayload<{ include: { stages: true } }>[])

      const req = new NextRequest('http://localhost:3000/api/pipelines')
      const { GET } = await import('@/app/api/pipelines/route')
      const response = await GET(req)

      expect(response.status).toBe(200)
      const data = await response.json()
      expect(data).toHaveProperty('pipelines')
    })
  })

  describe('POST /api/pipelines', () => {
    it('should create pipeline with stages', async () => {
      const { getAuth } = await import('@/lib/server/auth')
      const { prisma } = await import('@/lib/server/db')

      vi.mocked(getAuth).mockResolvedValue(createMockAuth())

      vi.mocked(prisma.pipeline.create).mockResolvedValue({
        id: 'new-pipeline',
        name: 'New Pipeline',
        workspaceId: 'ws-1',
        departmentId: null,
        orgUnitId: 'org-root',
        entityType: 'deals',
        deletedAt: null,
        createdAt: new Date(),
      } satisfies Prisma.PipelineGetPayload<{}>)

      const req = new NextRequest('http://localhost:3000/api/pipelines', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'token' },
        body: JSON.stringify({
          name: 'New Pipeline',
          orgUnitId: 'org-root',
        }),
      })

      const { POST } = await import('@/app/api/pipelines/route')
      const response = await POST(req)

      expect([200, 201]).toContain(response.status)
    })
  })
})

describe('voronkani boshqa bo\'limga biriktirish', () => {
  const request = (url: string, method: string, body: unknown) =>
    new NextRequest(`http://localhost:3000${url}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'token' },
      body: JSON.stringify(body),
    })

  beforeEach(async () => {
    vi.clearAllMocks()
    const { getAuth } = await import('@/lib/server/auth')
    const { canAccessPipelineScope } = await import('@/lib/server/pipeline-scope')
    vi.mocked(getAuth).mockResolvedValue(createMockAuth())
    vi.mocked(canAccessPipelineScope).mockResolvedValue(false)
  })

  afterEach(async () => {
    const { canAccessPipelineScope } = await import('@/lib/server/pipeline-scope')
    vi.mocked(canAccessPipelineScope).mockResolvedValue(true)
  })

  it('doirasidan tashqari bo\'limga voronka yaratilmaydi', async () => {
    const { pipelineService } = await import('@/lib/server/services')
    const { POST } = await import('@/app/api/pipelines/route')

    const response = await POST(request('/api/pipelines', 'POST', { name: 'Begona', orgUnitId: 'other-unit' }))

    expect(response.status).toBe(403)
    expect(pipelineService.create).not.toHaveBeenCalled()
  })

  it('doirasidan tashqari bo\'limga ko\'chirilmaydi, nomini o\'zgartirish esa ishlaydi', async () => {
    const { pipelineService } = await import('@/lib/server/services')
    const { PATCH } = await import('@/app/api/pipelines/[id]/route')
    const patch = (body: unknown) => PATCH(request('/api/pipelines/p1', 'PATCH', body), { params: Promise.resolve({ id: 'p1' }) })

    expect((await patch({ orgUnitId: 'other-unit' })).status).toBe(403)
    expect(pipelineService.update).not.toHaveBeenCalled()

    expect((await patch({ name: 'Yangi nom' })).status).toBe(200)
    expect(pipelineService.update).toHaveBeenCalledTimes(1)
  })

  it('juda uzun nom rad etiladi, eski uzun nomli voronka esa tahrirlanaveradi', async () => {
    const { pipelineService } = await import('@/lib/server/services')
    const { POST } = await import('@/app/api/pipelines/route')
    const { PATCH } = await import('@/app/api/pipelines/[id]/route')
    const patch = (body: unknown) => PATCH(request('/api/pipelines/p1', 'PATCH', body), { params: Promise.resolve({ id: 'p1' }) })
    const longName = 'n'.repeat(101)

    expect((await POST(request('/api/pipelines', 'POST', { name: longName }))).status).toBe(400)
    expect(pipelineService.create).not.toHaveBeenCalled()
    expect((await patch({ name: longName })).status).toBe(400)

    vi.mocked(pipelineService.getById).mockResolvedValueOnce(
      { ...mockPipeline, name: longName, entityType: 'deals' } as unknown as Awaited<ReturnType<typeof pipelineService.getById>>
    )
    expect((await patch({ name: longName })).status).toBe(200)
  })

  it('lidlari bor lid voronkasining turi o\'zgartirilmaydi', async () => {
    const { pipelineService } = await import('@/lib/server/services')
    const { PATCH } = await import('@/app/api/pipelines/[id]/route')
    const patch = () =>
      PATCH(request('/api/pipelines/p1', 'PATCH', { entityType: 'deals' }), { params: Promise.resolve({ id: 'p1' }) })
    vi.mocked(pipelineService.getById).mockResolvedValue(
      { ...mockPipeline, entityType: 'leads' } as unknown as Awaited<ReturnType<typeof pipelineService.getById>>
    )

    vi.mocked(pipelineService.countLeads).mockResolvedValueOnce(2)
    const blocked = await patch()
    expect(blocked.status).toBe(409)
    expect(await blocked.json()).toMatchObject({ code: 'PIPELINE_HAS_LEADS', leadsCount: 2 })
    expect(pipelineService.update).not.toHaveBeenCalled()

    expect((await patch()).status).toBe(200)
  })
})

describe('Stages API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

    describe('PATCH /api/stages/[id]', () => {
      it('should update stage name', async () => {
        const { getAuth } = await import('@/lib/server/auth')
        const { prisma } = await import('@/lib/server/db')

        const mockAuth: MockAuthContext = {
          user: { id: 'user-1', name: 'Test User' },
          workspace: { id: 'ws-1', name: 'Test Workspace', hasBranches: false, autoAssignLeads: false, structureMode: 'FLAT' },
          membership: { role: 'admin', departmentId: null, branchId: null, orgUnitId: 'org-root', permissions: [] },
          session: { id: 'sess-1' },
        }
        vi.mocked(getAuth).mockResolvedValue(mockAuth as ReturnType<typeof getAuth> extends Promise<infer T> ? T : never)

        const originalStage: MockStage = {
          id: 's1',
          name: 'Original Stage',
          workspaceId: 'ws-1',
          deletedAt: null,
        }
        vi.mocked(prisma.stage.findFirst).mockResolvedValue(originalStage as Stage)

        const updatedStage: MockStage = {
          id: 's1',
          name: 'Updated Stage',
          workspaceId: 'ws-1',
          deletedAt: null,
        }
        vi.mocked(prisma.stage.update).mockResolvedValue(updatedStage as Stage)

      const req = new NextRequest('http://localhost:3000/api/stages/s1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'token' },
        body: JSON.stringify({ name: 'Updated Stage' }),
      })

      const { PATCH } = await import('@/app/api/stages/[id]/route')
      const response = await PATCH(req, { params: Promise.resolve({ id: 's1' }) })

      expect(response.status).toBe(200)
    })
  })
})
