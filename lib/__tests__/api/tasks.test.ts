import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import type { Prisma } from '@prisma/client'

// Get the exact return types from the repository
type TaskFromRepository = Awaited<ReturnType<typeof import('@/lib/server/services/task/task.repository').findTasks>>[0]
type WorkspaceMember = Prisma.WorkspaceMemberGetPayload<{}>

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

vi.mock('@/lib/server/api-handler', () => ({
  withAuth: vi.fn((handler) => async (req: NextRequest) => {
    const { getAuth } = await import('@/lib/server/auth')
    const auth = await getAuth(req)
    const params = {}
    return handler(req, auth as any, params)
  }),
}))

vi.mock('@/lib/server/services/task/task.service', () => ({
  taskService: {
    findMany: vi.fn(),
    findAllBuckets: vi.fn(),
    create: vi.fn(),
    validateOwner: vi.fn(),
    findById: vi.fn(),
    complete: vi.fn(),
  },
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
        membership: { role: 'admin' },
        session: { id: 'sess-1' },
      } as any)

      const { taskService } = await import('@/lib/server/services/task/task.service')

      vi.mocked(taskService.findMany).mockResolvedValue({
        data: [
          { id: 't1', title: 'Task 1', dueAt: new Date(), isDone: false, type: 'call' as const, contactId: null, dealId: null, ownerId: 'user-1', contact: null, deal: null, owner: { id: 'user-1', name: 'User 1', avatarUrl: null }, doneAt: null } satisfies TaskFromRepository,
          { id: 't2', title: 'Task 2', dueAt: new Date(), isDone: true, type: 'call' as const, contactId: null, dealId: null, ownerId: 'user-1', contact: null, deal: null, owner: { id: 'user-1', name: 'User 1', avatarUrl: null }, doneAt: new Date() } satisfies TaskFromRepository,
        ],
      })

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

      const { taskService } = await import('@/lib/server/services/task/task.service')

      vi.mocked(taskService.findMany).mockResolvedValue({
        data: [],
      })

      const req = new NextRequest('http://localhost:3000/api/tasks?assigneeId=user-1')
      const { GET } = await import('@/app/api/tasks/route')
      const response = await GET(req)

      expect(response.status).toBe(200)
    })
  })

  describe('POST /api/tasks', () => {
    it('should create task with valid data', async () => {
      const { getAuth } = await import('@/lib/server/auth')
      const { taskService } = await import('@/lib/server/services/task/task.service')

      vi.mocked(getAuth).mockResolvedValue({
        user: { id: 'user-1' },
        workspace: { id: 'ws-1' },
        membership: { role: 'admin' },
        session: { id: 'sess-1' },
      } as any)

      vi.mocked(taskService.validateOwner).mockResolvedValue({
        id: 'member-1',
        userId: 'user-1',
        workspaceId: 'ws-1',
        role: 'admin',
        branchId: null,
        departmentId: null,
        customRoleId: null,
        lastAssignedAt: null,
        createdAt: new Date(),
      } satisfies WorkspaceMember)

      vi.mocked(taskService.create).mockResolvedValue({
        id: 'new-task',
        type: 'call' as const,
        title: 'New Task',
        dueAt: new Date(),
        isDone: false,
        doneAt: null,
        contactId: null,
        dealId: null,
        ownerId: 'user-1',
        createdAt: new Date(),
        description: null,
        reminderAt: null,
        reminderSent: false,
        contact: null,
        deal: null,
        owner: { id: 'user-1', name: 'Test User', email: 'test@example.com', avatarUrl: null },
        assignees: [],
      } as any)

      const req = new NextRequest('http://localhost:3000/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'token' },
        body: JSON.stringify({
          type: 'task',
          title: 'New Task',
          dueAt: new Date().toISOString(),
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
        membership: { role: 'admin' },
        session: { id: 'sess-1' },
      } as any)

      const { taskService } = await import('@/lib/server/services/task/task.service')

      vi.mocked(taskService.findById).mockResolvedValue({
        id: 't1',
        type: 'call' as const,
        title: 'Test Task',
        dueAt: new Date(),
        isDone: false,
        doneAt: null,
        contactId: null,
        dealId: null,
        ownerId: 'user-1',
        createdAt: new Date(),
        description: null,
        reminderAt: null,
        reminderSent: false,
        contact: null,
        deal: null,
        owner: { id: 'user-1', name: 'Test User', email: 'test@example.com', avatarUrl: null },
        assignees: [],
      } as any)

      vi.mocked(taskService.complete).mockResolvedValue({
        id: 't1',
        type: 'call' as const,
        title: 'Test Task',
        dueAt: new Date(),
        isDone: true,
        doneAt: new Date(),
        contactId: null,
        dealId: null,
        ownerId: 'user-1',
        createdAt: new Date(),
        description: null,
        reminderAt: null,
        reminderSent: false,
        contact: null,
        deal: null,
        owner: { id: 'user-1', name: 'Test User', email: 'test@example.com', avatarUrl: null },
        assignees: [],
      } as any)

      vi.mocked(prisma.task.update).mockResolvedValue({
        id: 't1',
        type: 'call' as const,
        title: 'Test Task',
        dueAt: new Date(),
        isDone: true,
        doneAt: new Date(),
        contactId: null,
        dealId: null,
        ownerId: 'user-1',
        createdAt: new Date(),
        description: null,
        reminderAt: null,
        reminderSent: false,
        contact: null,
        deal: null,
        owner: { id: 'user-1', name: 'Test User', email: 'test@example.com', avatarUrl: null },
        assignees: [],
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
