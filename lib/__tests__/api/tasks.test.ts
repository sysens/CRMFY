import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import type { Prisma, Role, Task } from '@prisma/client'

type TaskFromRepository = Awaited<ReturnType<typeof import('@/lib/server/services/task/task.repository').findTasks>>[0]
type WorkspaceMember = Prisma.WorkspaceMemberGetPayload<{}>

interface MockAuthContext {
  user: { id: string }
  workspace: { id: string }
  membership: { role: Role | string }
  session: { id: string }
}

interface MockTask {
  id: string
  type: 'call' | 'meet' | 'message' | 'email'
  title: string
  dueAt: Date
  isDone: boolean
  doneAt: Date | null
  contactId: string | null
  dealId: string | null
  ownerId: string
  createdAt: Date
  description: string | null
  reminderAt: Date | null
  reminderSent: boolean
  contact: { id: string; name: string } | null
  deal: { id: string; title: string } | null
  owner: { id: string; name: string; email?: string; avatarUrl: string | null }
  assignees?: unknown[]
}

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
  validateCsrfToken: vi.fn(() => Promise.resolve({ valid: true })),
  isMutatingMethod: vi.fn((method) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)),
}))

vi.mock('@/lib/server/permissions', () => ({
  hasResourceActionForAuth: vi.fn(() => Promise.resolve(true)),
  hasPermissionForAuth: vi.fn(() => Promise.resolve(true)),
}))

vi.mock('@/lib/server/api-handler', () => ({
  withAuth: vi.fn((handler) => async (req: NextRequest) => {
    const { getAuth } = await import('@/lib/server/auth')
    const auth = await getAuth(req)
    const params = {}
    return handler(req, auth as MockAuthContext, params)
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

        const mockAuth: MockAuthContext = {
          user: { id: 'user-1' },
          workspace: { id: 'ws-1' },
          membership: { role: 'admin' },
          session: { id: 'sess-1' },
        }
        vi.mocked(getAuth).mockResolvedValue(mockAuth as ReturnType<typeof getAuth> extends Promise<infer T> ? T : never)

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

        const mockAuth: MockAuthContext = {
          user: { id: 'user-1' },
          workspace: { id: 'ws-1' },
          membership: { role: 'MANAGER' },
          session: { id: 'sess-1' },
        }
        vi.mocked(getAuth).mockResolvedValue(mockAuth as ReturnType<typeof getAuth> extends Promise<infer T> ? T : never)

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

        const mockAuth: MockAuthContext = {
          user: { id: 'user-1' },
          workspace: { id: 'ws-1' },
          membership: { role: 'admin' },
          session: { id: 'sess-1' },
        }
        vi.mocked(getAuth).mockResolvedValue(mockAuth as ReturnType<typeof getAuth> extends Promise<infer T> ? T : never)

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

        const newTask: MockTask = {
          id: 'new-task',
          type: 'call',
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
        }
        vi.mocked(taskService.create).mockResolvedValue(newTask as Task & { contact: null; deal: null; owner: { id: string; name: string; email: string; avatarUrl: string | null }; assignees: never[] })

      const req = new NextRequest('http://localhost:3000/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'token' },
        body: JSON.stringify({
          type: 'call',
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
        const { getAuth } = await import('@/lib/server/auth')
        const { prisma } = await import('@/lib/server/db')

        const mockAuth: MockAuthContext = {
          user: { id: 'user-1' },
          workspace: { id: 'ws-1' },
          membership: { role: 'admin' },
          session: { id: 'sess-1' },
        }
        vi.mocked(getAuth).mockResolvedValue(mockAuth as ReturnType<typeof getAuth> extends Promise<infer T> ? T : never)

        const { taskService } = await import('@/lib/server/services/task/task.service')

        const foundTask: MockTask = {
          id: 't1',
          type: 'call',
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
        }
        vi.mocked(taskService.findById).mockResolvedValue(foundTask as Task & { contact: null; deal: null; owner: { id: string; name: string; email: string; avatarUrl: string | null }; assignees: never[] })

        const completedTask: MockTask = {
          id: 't1',
          type: 'call',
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
        }
        vi.mocked(taskService.complete).mockResolvedValue(completedTask as Task & { contact: null; deal: null; owner: { id: string; name: string; email: string; avatarUrl: string | null }; assignees: never[] })

        vi.mocked(prisma.task.update).mockResolvedValue(completedTask as unknown as Task)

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
