import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/server/db', () => ({
  prisma: {
    pipeline: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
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
}))

vi.mock('@/lib/server/auth', () => ({
  getAuth: vi.fn(),
}))

vi.mock('@/lib/server/csrf', () => ({
  validateCsrfToken: vi.fn(() => true),
  isMutatingMethod: vi.fn((method) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)),
}))

vi.mock('@/lib/server/cache', () => ({
  withCache: vi.fn((key, ttl, fn) => fn()),
  invalidateCache: vi.fn(),
  CACHE_TTL: { PIPELINES: 300 },
}))

vi.mock('@/lib/server/audit-logger', () => ({
  createAuditLog: vi.fn(),
  AuditAction: {
    CREATE: 'CREATE',
  },
}))

describe('Pipelines API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('GET /api/pipelines', () => {
    it('should return all pipelines', async () => {
      const { getAuth } = await import('@/lib/server/auth')
      const { prisma } = await import('@/lib/server/db')

      vi.mocked(getAuth).mockResolvedValue({
        user: { id: 'user-1', name: 'Test User' },
        workspace: { id: 'ws-1', name: 'Test Workspace' },
        membership: { role: 'admin' },
        session: { id: 'sess-1' },
      } as any)

      vi.mocked(prisma.pipeline.findMany).mockResolvedValue([
        {
          id: 'p1',
          name: 'Sales Pipeline',
          stages: [
            { id: 's1', name: 'Lead', order: 0 },
            { id: 's2', name: 'Qualified', order: 1 },
          ]
        },
      ] as any)

      const req = new NextRequest('http://localhost:3000/api/pipelines')
      const { GET } = await import('@/app/api/pipelines/route')
      const response = await GET(req)

      expect(response.status).toBe(200)
      const data = await response.json()
      expect(Array.isArray(data.data || data)).toBe(true)
    })
  })

  describe('POST /api/pipelines', () => {
    it('should create pipeline with stages', async () => {
      const { getAuth } = await import('@/lib/server/auth')
      const { prisma } = await import('@/lib/server/db')

      vi.mocked(getAuth).mockResolvedValue({
        user: { id: 'user-1', name: 'Test User' },
        workspace: { id: 'ws-1', name: 'Test Workspace' },
        membership: { role: 'admin' },
        session: { id: 'sess-1' },
      } as any)

      vi.mocked(prisma.pipeline.create).mockResolvedValue({
        id: 'new-pipeline',
        name: 'New Pipeline',
      } as any)

      const req = new NextRequest('http://localhost:3000/api/pipelines', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'token' },
        body: JSON.stringify({
          name: 'New Pipeline',
          stages: ['Lead', 'Qualified', 'Proposal', 'Closed'],
        }),
      })

      const { POST } = await import('@/app/api/pipelines/route')
      const response = await POST(req)

      expect([200, 201]).toContain(response.status)
    })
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

      vi.mocked(getAuth).mockResolvedValue({
        user: { id: 'user-1', name: 'Test User' },
        workspace: { id: 'ws-1', name: 'Test Workspace' },
        membership: { role: 'admin' },
        session: { id: 'sess-1' },
      } as any)

      vi.mocked(prisma.stage.findFirst).mockResolvedValue({
        id: 's1',
        name: 'Original Stage',
        workspaceId: 'ws-1',
        deletedAt: null,
      } as any)

      vi.mocked(prisma.stage.update).mockResolvedValue({
        id: 's1',
        name: 'Updated Stage',
      } as any)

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
