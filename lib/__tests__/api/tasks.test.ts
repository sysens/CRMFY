import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/server/db', () => ({
  prisma: {
    task: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      count: vi.fn(),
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

describe('Tasks API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('GET /api/tasks', () => {
    it('should return tasks for workspace', async () => {
      const { getAuth } = await import('@/lib/server/auth')
      const { prisma } = await import('@/lib/server/db')

      vi.mocked(getAuth).mockResolvedValue({
        user: { id: 'user-1' },
        workspace: { id: 'ws-1' },
        membership: { role: 'ADMIN' },
        session: { id: 'sess-1' },
      } as any)

      vi.mocked(prisma.task.findMany).mockResolvedValue([
        { id: 't1', title: 'Task 1', dueDate: new Date(), completed: false },
        { id: 't2', title: 'Task 2', dueDate: new Date(), completed: true },
      ] as any)

      const req = new NextRequest('http://localhost:3000/api/tasks')
      const { GET } = await import('@/app/api/tasks/route')
      const response = await GET(req)

      expect(response.status).toBe(200)
    })

    it('should filter tasks by assignee', async () => {
      const { getAuth } = await import('@/lib/server/auth')
      const { prisma } = await import('@/lib/server/db')

      vi.mocked(getAuth).mockResolvedValue({
        user: { id: 'user-1' },
        workspace: { id: 'ws-1' },
        membership: { role: 'MANAGER' },
        session: { id: 'sess-1' },
      } as any)

      vi.mocked(prisma.task.findMany).mockResolvedValue([])

      const req = new NextRequest('http://localhost:3000/api/tasks?assigneeId=user-1')
      const { GET } = await import('@/app/api/tasks/route')
      const response = await GET(req)

      expect(response.status).toBe(200)
    })
  })

  describe('POST /api/tasks', () => {
    it('should create task with valid data', async () => {
      const { getAuth } = await import('@/lib/server/auth')
      const { prisma } = await import('@/lib/server/db')

      vi.mocked(getAuth).mockResolvedValue({
        user: { id: 'user-1' },
        workspace: { id: 'ws-1' },
        membership: { role: 'ADMIN' },
        session: { id: 'sess-1' },
      } as any)

      vi.mocked(prisma.task.create).mockResolvedValue({
        id: 'new-task',
        title: 'New Task',
        dueDate: new Date(),
      } as any)

      const req = new NextRequest('http://localhost:3000/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'token' },
        body: JSON.stringify({
          title: 'New Task',
          dueDate: new Date().toISOString(),
        }),
      })

      const { POST } = await import('@/app/api/tasks/route')
      const response = await POST(req)

      expect([200, 201]).toContain(response.status)
    })
  })

  describe('POST /api/tasks/[id]/complete', () => {
    it('should mark task as complete', async () => {
      // ... existing setup ...
      const { getAuth } = await import('@/lib/server/auth')
      const { prisma } = await import('@/lib/server/db')

      vi.mocked(getAuth).mockResolvedValue({
        user: { id: 'user-1' },
        workspace: { id: 'ws-1' },
        membership: { role: 'ADMIN' },
        session: { id: 'sess-1' },
      } as any)

      vi.mocked(prisma.task.findUnique).mockResolvedValue({
        id: 't1',
        workspaceId: 'ws-1',
        completed: false,
      } as any)

      vi.mocked(prisma.task.update).mockResolvedValue({
        id: 't1',
        completed: true,
        completedAt: new Date(),
      } as any)

      const req = new NextRequest('http://localhost:3000/api/tasks/t1/complete', {
        method: 'POST',
        headers: { 'X-CSRF-Token': 'token' },
      })

      const { POST } = await import('@/app/api/tasks/[id]/complete/route')
      const response = await POST(req, { params: Promise.resolve({ id: 't1' }) })

      expect(response.status).toBe(200)
    })
  })
})
