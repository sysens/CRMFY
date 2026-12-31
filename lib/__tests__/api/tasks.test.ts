import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import type { Prisma, Role } from '@prisma/client'

type TaskFromRepository =
  Awaited<ReturnType<typeof import('@/lib/server/services/task/task.repository').findTasks>>[0]
type WorkspaceMember = Prisma.WorkspaceMemberGetPayload<{}>

interface MockAuthContext {
  user: { id: string }
  workspace: { id: string }
  membership: { role: Role }
  session: { id: string }
}

const getAuthMock = vi.fn()
const validateCsrfTokenMock = vi.fn()
const hasResourceActionForAuthMock = vi.fn()
const hasPermissionForAuthMock = vi.fn()
const getIsolatedPrismaMock = vi.fn()
const rateLimitMock = vi.fn()
const getIPMock = vi.fn()
const recordTimelineEventMock = vi.fn()
const emitEventMock = vi.fn()
const createAuditLogMock = vi.fn()

const findManyMock = vi.fn()
const findAllBucketsMock = vi.fn()
const createMock = vi.fn()
const validateContactMock = vi.fn()
const validateDealMock = vi.fn()
const validateLeadMock = vi.fn()
const validateAssigneesMock = vi.fn()
const notifyTaskAssignmentMock = vi.fn()
const validateOwnerMock = vi.fn()
const findByIdMock = vi.fn()
const completeMock = vi.fn()
const updateMock = vi.fn()

vi.mock('@/lib/server/auth', () => ({
  getAuth: getAuthMock,
}))

vi.mock('@/lib/server/db', () => ({
  getIsolatedPrisma: getIsolatedPrismaMock,
  prisma: {},
  runWithDbRequestScope: vi.fn(async (_scope: { workspaceId: string }, fn: () => Promise<unknown>) => fn()),
}))

vi.mock('@/lib/server/csrf', () => ({
  validateCsrfToken: validateCsrfTokenMock,
  isMutatingMethod: vi.fn((method: string) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)),
}))

vi.mock('@/lib/server/permissions', () => ({
  hasResourceActionForAuth: hasResourceActionForAuthMock,
  hasPermissionForAuth: hasPermissionForAuthMock,
  canAccessEntity: async (auth: MockAuthContext, entity: { ownerId?: string | null }, permission: string) =>
    (await hasPermissionForAuthMock(auth, permission)) || entity.ownerId === auth.user.id,
}))

vi.mock('@/lib/server/rate-limit', () => ({
  rateLimit: rateLimitMock,
  getIP: getIPMock,
  resolveRateLimitOnError: vi.fn((strategy: 'allow' | 'deny' | 'memory-fallback') => strategy),
}))

vi.mock('@/lib/server/events', () => ({
  emitEvent: emitEventMock,
  recordTimelineEvent: recordTimelineEventMock,
}))

vi.mock('@/lib/server/audit-logger', () => ({
  AuditAction: {
    UPDATE: 'UPDATE',
    DELETE: 'DELETE',
  },
  createAuditLog: createAuditLogMock,
}))

vi.mock('@/lib/server/services/task/task.service', () => ({
  isTaskParticipant: (task: { ownerId: string; assignees?: { id: string }[] | null }, userId: string) =>
    task.ownerId === userId || (task.assignees ?? []).some((assignee) => assignee.id === userId),
  taskService: {
    findMany: findManyMock,
    findAllBuckets: findAllBucketsMock,
    create: createMock,
    validateContact: validateContactMock,
    validateDeal: validateDealMock,
    validateLead: validateLeadMock,
    validateAssignees: validateAssigneesMock,
    notifyTaskAssignment: notifyTaskAssignmentMock,
    validateOwner: validateOwnerMock,
    findById: findByIdMock,
    complete: completeMock,
    update: updateMock,
  },
}))

function createMockAuth(overrides?: Partial<MockAuthContext>): MockAuthContext {
  return {
    user: { id: 'user-1' },
    workspace: { id: 'ws-1' },
    membership: { role: 'admin' as Role },
    session: { id: 'sess-1' },
    ...overrides,
  }
}

function createTask(overrides?: Partial<TaskFromRepository>): TaskFromRepository {
  return {
    id: 'task-1',
    type: 'call',
    title: 'Task 1',
    dueAt: new Date('2026-03-10T10:00:00.000Z'),
    contactId: null,
    dealId: null,
    ownerId: 'user-1',
    isDone: false,
    doneAt: null,
    contact: null,
    deal: null,
    owner: {
      id: 'user-1',
      name: 'User 1',
      avatarUrl: null,
    },
    ...overrides,
  }
}

describe('Tasks API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.resetModules()

    getAuthMock.mockResolvedValue(createMockAuth())
    validateCsrfTokenMock.mockResolvedValue({ valid: true })
    hasResourceActionForAuthMock.mockResolvedValue(true)
    hasPermissionForAuthMock.mockResolvedValue(true)
    getIsolatedPrismaMock.mockReturnValue({})
    rateLimitMock.mockResolvedValue({ isAllowed: true, retryAfter: 0 })
    getIPMock.mockReturnValue('127.0.0.1')
    emitEventMock.mockResolvedValue(undefined)
    recordTimelineEventMock.mockResolvedValue(undefined)
    createAuditLogMock.mockResolvedValue(undefined)
    findManyMock.mockResolvedValue({ data: [createTask(), createTask({ id: 'task-2', isDone: true, doneAt: new Date('2026-03-10T12:00:00.000Z') })] })
    findAllBucketsMock.mockResolvedValue({ buckets: [] })
    createMock.mockResolvedValue(createTask({ id: 'task-new', title: 'New Task' }))
    validateContactMock.mockResolvedValue({ id: 'contact-1' })
    validateDealMock.mockResolvedValue({ id: 'deal-1' })
    validateLeadMock.mockResolvedValue({ id: 'lead-1' })
    validateAssigneesMock.mockResolvedValue(true)
    notifyTaskAssignmentMock.mockResolvedValue(undefined)
    validateOwnerMock.mockResolvedValue({
      id: 'member-1',
      userId: 'user-1',
      workspaceId: 'ws-1',
      role: 'admin',
      branchId: null,
      departmentId: null,
      customRoleId: null,
      lastAssignedAt: null,
      createdAt: new Date('2026-03-09T10:00:00.000Z'),
    } satisfies WorkspaceMember)
    findByIdMock.mockResolvedValue(createTask())
    completeMock.mockResolvedValue(createTask({ isDone: true, doneAt: new Date('2026-03-10T12:00:00.000Z') }))
  })

  describe('GET /api/tasks', () => {
    it('should return tasks for workspace', async () => {
      const req = new NextRequest('http://localhost:3000/api/tasks')
      const { GET } = await import('@/app/api/tasks/route')

      const response = await GET(req)

      expect(response.status).toBe(200)
      expect(findManyMock).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: 'ws-1',
          ownerId: undefined,
          limit: 200,
        })
      )
    })

    it('should scope tasks to tasks the user owns or is assigned to when tasks:view_all is missing', async () => {
      hasPermissionForAuthMock.mockImplementation(async (_auth: MockAuthContext, permission: string) => permission !== 'tasks:view_all')

      const req = new NextRequest('http://localhost:3000/api/tasks?ownerId=user-2')
      const { GET } = await import('@/app/api/tasks/route')

      const response = await GET(req)

      expect(response.status).toBe(200)
      expect(findManyMock).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: 'ws-1',
          visibleToUserId: 'user-1',
        })
      )
    })

    it('should reject a non-numeric limit', async () => {
      const req = new NextRequest('http://localhost:3000/api/tasks?limit=abc')
      const { GET } = await import('@/app/api/tasks/route')

      const response = await GET(req)

      expect(response.status).toBe(400)
      expect(findManyMock).not.toHaveBeenCalled()
    })

    it('should order done tasks by completion date', async () => {
      const req = new NextRequest('http://localhost:3000/api/tasks?done=true&limit=50&offset=50')
      const { GET } = await import('@/app/api/tasks/route')

      const response = await GET(req)

      expect(response.status).toBe(200)
      expect(findManyMock).toHaveBeenCalledWith(
        expect.objectContaining({ isDone: true, orderBy: 'doneAt', limit: 50, offset: 50 })
      )
    })
  })

  describe('POST /api/tasks', () => {
    it('should create task with valid data', async () => {
      const req = new NextRequest('http://localhost:3000/api/tasks', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': 'token',
        },
        body: JSON.stringify({
          type: 'call',
          title: 'New Task',
          dueAt: new Date('2026-03-11T10:00:00.000Z').toISOString(),
        }),
      })

      const { POST } = await import('@/app/api/tasks/route')
      const response = await POST(req)

      expect([200, 201]).toContain(response.status)
      expect(createMock).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: 'ws-1',
          ownerId: 'user-1',
          title: 'New Task',
        })
      )
      expect(notifyTaskAssignmentMock).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: 'ws-1',
          taskId: 'task-new',
        })
      )
      expect(recordTimelineEventMock).toHaveBeenCalled()
    })

    it('should reject a reminder that is not before the due date', async () => {
      const { POST } = await import('@/app/api/tasks/route')
      const response = await POST(
        new NextRequest('http://localhost:3000/api/tasks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'token' },
          body: JSON.stringify({
            type: 'call',
            title: 'New Task',
            dueAt: '2026-03-11T10:00:00.000Z',
            reminderAt: '2026-03-11T10:00:00.000Z',
          }),
        })
      )

      expect(response.status).toBe(400)
      expect((await response.json()).error).toBe("Eslatma vaqti vazifa muddatidan oldin bo'lishi kerak")
      expect(createMock).not.toHaveBeenCalled()
    })

    const post = async (body: object) => {
      const { POST } = await import('@/app/api/tasks/route')
      return POST(
        new NextRequest('http://localhost:3000/api/tasks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'token' },
          body: JSON.stringify({ type: 'call', title: 'New Task', dueAt: '2026-03-11T10:00:00.000Z', ...body }),
        })
      )
    }

    it('should reject a year typed with two digits', async () => {
      expect((await post({ dueAt: '0026-03-11T10:00:00.000Z' })).status).toBe(400)
      expect((await post({ reminderAt: '0026-03-11T09:00:00.000Z' })).status).toBe(400)
      expect(createMock).not.toHaveBeenCalled()
    })

    it('should say why a too short or too long title or description is rejected', async () => {
      for (const [body, reason] of [
        [{ title: ' ab ' }, 'kamida 3 ta'],
        [{ title: 'a'.repeat(201) }, 'maksimal 200 ta'],
        [{ description: 'a'.repeat(1001) }, 'maksimal 1000 ta'],
      ] as const) {
        const response = await post(body)
        expect(response.status).toBe(400)
        expect((await response.json()).error).toContain(reason)
      }
      expect((await (await post({ title: 5 })).json()).error).toBe("So'rov ma'lumotlari noto'g'ri")
      expect(createMock).not.toHaveBeenCalled()
    })

    it('should answer 404 for a contact, deal or lead the employee cannot see', async () => {
      hasPermissionForAuthMock.mockResolvedValue(false)
      validateContactMock.mockResolvedValue({ id: 'contact-1', ownerId: 'user-2' })
      validateDealMock.mockResolvedValue({ id: 'deal-1', ownerId: null })
      validateLeadMock.mockResolvedValue({ id: 'lead-1', ownerId: 'user-2', status: 'NEW' })

      for (const [link, error] of [
        [{ contactId: 'contact-1' }, 'Kontakt topilmadi'],
        [{ dealId: 'deal-1' }, 'Bitim topilmadi'],
        [{ leadId: 'lead-1' }, 'Lid topilmadi'],
      ] as const) {
        const response = await post(link)
        expect(response.status).toBe(404)
        expect((await response.json()).error).toBe(error)
      }
      expect(createMock).not.toHaveBeenCalled()

      // O'z bitimi, lekin bitimlar bo'limini ko'rish huquqi yo'q
      validateDealMock.mockResolvedValue({ id: 'deal-1', ownerId: 'user-1' })
      hasResourceActionForAuthMock.mockImplementation(async (_auth: MockAuthContext, resource: string) => resource !== 'deals')
      expect((await post({ dealId: 'deal-1' })).status).toBe(404)

      hasResourceActionForAuthMock.mockResolvedValue(true)
      expect((await post({ dealId: 'deal-1' })).status).toBe(200)
    })
  })

  describe('PATCH /api/tasks/[id]', () => {
    const patch = async (body: object) => {
      const { PATCH } = await import('@/app/api/tasks/[id]/route')
      return PATCH(
        new NextRequest('http://localhost:3000/api/tasks/task-1', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'token' },
          body: JSON.stringify(body),
        }),
        { params: Promise.resolve({ id: 'task-1' }) }
      )
    }

    it('should reject a reminder that is not before the due date', async () => {
      // Joriy muddat: 2026-03-10T10:00Z
      const late = await patch({ reminderAt: '2026-03-10T10:00:00.000Z' })
      expect(late.status).toBe(400)
      expect((await late.json()).error).toBe("Eslatma vaqti vazifa muddatidan oldin bo'lishi kerak")
      expect(updateMock).not.toHaveBeenCalled()

      updateMock.mockResolvedValue(createTask())
      const moved = await patch({ reminderAt: '2026-03-10T10:00:00.000Z', dueAt: '2026-03-11T10:00:00.000Z' })
      expect(moved.status).toBe(200)
      expect(updateMock).toHaveBeenCalledOnce()
    })

    it('should limit the title and description like the form does', async () => {
      expect((await (await patch({ title: 'ab' })).json()).error).toContain('kamida 3 ta')
      expect((await (await patch({ description: 'a'.repeat(1001) })).json()).error).toContain('maksimal 1000 ta')
      expect(updateMock).not.toHaveBeenCalled()
    })

    it('should check only a changed link, so an assignee can save a task of an unseen deal', async () => {
      hasPermissionForAuthMock.mockImplementation(async (_auth: MockAuthContext, permission: string) => !permission.endsWith(':view_all'))
      findByIdMock.mockResolvedValue(createTask({ dealId: 'deal-1' }))
      validateDealMock.mockResolvedValue({ id: 'deal-2', ownerId: 'user-2' })
      updateMock.mockResolvedValue(createTask({ dealId: 'deal-1' }))

      expect((await patch({ title: 'Yangi nom', dealId: 'deal-1' })).status).toBe(200)
      expect((await patch({ dealId: null })).status).toBe(200)

      const foreign = await patch({ dealId: 'deal-2' })
      expect(foreign.status).toBe(404)
      expect((await foreign.json()).error).toBe('Bitim topilmadi')
      expect((await patch({ dueAt: '0026-03-11T10:00:00.000Z' })).status).toBe(400)
      expect(updateMock).toHaveBeenCalledTimes(2)
    })
  })

  describe('POST /api/tasks/[id]/complete as assignee', () => {
    it('should allow an assignee without tasks:edit_all to complete the task', async () => {
      hasPermissionForAuthMock.mockImplementation(async (_auth: MockAuthContext, permission: string) => permission !== 'tasks:edit_all')
      findByIdMock.mockResolvedValue({ ...createTask({ ownerId: 'user-9' }), assignees: [{ id: 'user-1' }] })

      const req = new NextRequest('http://localhost:3000/api/tasks/task-1/complete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': 'token',
        },
        body: JSON.stringify({ done: true }),
      })

      const { POST } = await import('@/app/api/tasks/[id]/complete/route')
      const response = await POST(req, { params: Promise.resolve({ id: 'task-1' }) })

      expect(response.status).toBe(200)
      expect(completeMock).toHaveBeenCalledWith('task-1', 'ws-1', true)
    })
  })

  describe('POST /api/tasks/[id]/complete', () => {
    it('should mark task as complete', async () => {
      const req = new NextRequest('http://localhost:3000/api/tasks/task-1/complete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': 'token',
        },
        body: JSON.stringify({
          done: true,
        }),
      })

      const { POST } = await import('@/app/api/tasks/[id]/complete/route')
      const response = await POST(req, { params: Promise.resolve({ id: 'task-1' }) })

      expect(response.status).toBe(200)
      expect(findByIdMock).toHaveBeenCalledWith('task-1', 'ws-1')
      expect(completeMock).toHaveBeenCalledWith('task-1', 'ws-1', true)
      expect(createAuditLogMock).toHaveBeenCalled()
      expect(recordTimelineEventMock).toHaveBeenCalled()
    })
  })
})
