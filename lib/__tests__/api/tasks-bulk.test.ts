import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import type { Role } from '@prisma/client'

const createMockAuth = () => ({
  user: {
    id: 'user-1',
    email: 'user@example.com',
    name: 'User',
    avatarUrl: null,
    isAdmin: false,
    createdAt: new Date(),
  },
  workspace: {
    id: 'ws-1',
    name: 'Workspace',
    hasBranches: false,
    autoAssignLeads: false,
    createdAt: new Date(),
  },
  membership: {
    workspaceId: 'ws-1',
    userId: 'user-1',
    role: 'admin' as Role,
    branchId: null,
  },
  session: {
    id: 'sess-1',
    userId: 'user-1',
    workspaceId: 'ws-1',
    ipAddress: '127.0.0.1',
    userAgent: 'test-agent',
    expiresAt: new Date(Date.now() + 60_000),
  },
})

const taskFindMany = vi.fn()
const taskUpdateMany = vi.fn()
const notificationUpdateMany = vi.fn()
const createAuditLog = vi.fn()
const emitEvent = vi.fn()
const recordTimelineEvent = vi.fn()
const hasPermissionForAuth = vi.fn()

vi.mock('@/lib/server/db', () => ({
  prisma: {
    task: {
      findMany: taskFindMany,
      updateMany: taskUpdateMany,
    },
    notification: { updateMany: notificationUpdateMany },
    $transaction: (operations: Promise<unknown>[]) => Promise.all(operations),
  },
}))

vi.mock('@/lib/server/auth', () => ({
  getAuth: vi.fn(() => Promise.resolve(createMockAuth())),
}))

vi.mock('@/lib/server/csrf', () => ({
  validateCsrfToken: vi.fn(() => Promise.resolve({ valid: true })),
}))

vi.mock('@/lib/server/permissions', () => ({
  hasResourceActionForAuth: vi.fn(() => Promise.resolve(true)),
  hasPermissionForAuth,
}))

vi.mock('@/lib/server/audit-logger', () => ({
  AuditAction: {
    UPDATE: 'UPDATE',
    DELETE: 'DELETE',
  },
  createAuditLog,
}))

vi.mock('@/lib/server/events', () => ({
  emitEvent,
  recordTimelineEvent,
}))

vi.mock('@/lib/server/cache', () => ({
  bumpDashboardCacheVersion: vi.fn(() => Promise.resolve()),
}))

describe('Tasks bulk API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    hasPermissionForAuth.mockResolvedValue(true)

    taskFindMany.mockResolvedValue([
      {
        id: 'task-1',
        ownerId: 'user-1',
      },
    ])

    taskUpdateMany.mockResolvedValue({ count: 1 })
  })

  it('writes doneAt when bulk-completing tasks', async () => {
    const req = new NextRequest('http://localhost:3000/api/tasks/bulk', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': 'token',
      },
      body: JSON.stringify({
        ids: ['task-1'],
        done: true,
      }),
    })

    const { PATCH } = await import('@/app/api/tasks/bulk/route')
    const response = await PATCH(req)

    expect(response.status).toBe(200)
    expect(taskUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          isDone: true,
          doneAt: expect.any(Date),
        }),
      })
    )
    expect(notificationUpdateMany.mock.calls[0]?.[0].where).toMatchObject({ workspaceId: 'ws-1', link: { in: ['/tasks?id=task-1'] } })
    expect(createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({
          done: true,
        }),
      })
    )
    expect(emitEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'task.status_changed',
        workspaceId: 'ws-1',
        entityId: 'task-1',
        payload: expect.objectContaining({
          isDone: true,
          status: 'completed',
        }),
      })
    )
  })

  it('clears doneAt when reopening tasks in bulk', async () => {
    const req = new NextRequest('http://localhost:3000/api/tasks/bulk', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': 'token',
      },
      body: JSON.stringify({
        ids: ['task-1'],
        done: false,
      }),
    })

    const { PATCH } = await import('@/app/api/tasks/bulk/route')
    const response = await PATCH(req)

    expect(response.status).toBe(200)
    expect(taskUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          isDone: false,
          doneAt: null,
        },
      })
    )
    // Vaqti o'tib ketgan eslatma qayta ochilganda yuborilmaydi
    expect(taskUpdateMany.mock.calls[0][0]).toMatchObject({
      where: { id: { in: ['task-1'] }, reminderAt: { lte: expect.any(Date) } },
      data: { reminderSent: true },
    })
  })

  const patch = async (body: object) => {
    const { PATCH } = await import('@/app/api/tasks/bulk/route')
    return PATCH(
      new NextRequest('http://localhost:3000/api/tasks/bulk', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'token' },
        body: JSON.stringify(body),
      })
    )
  }

  it('writes the completion to the task, contact and deal history', async () => {
    taskFindMany.mockResolvedValue([
      { id: 'task-1', ownerId: 'user-1', isDone: false, title: 'A', type: 'call', contactId: 'contact-1', dealId: 'deal-1' },
      { id: 'task-2', ownerId: 'user-1', isDone: false, title: 'B', type: 'call', contactId: null, dealId: null },
    ])

    await patch({ ids: ['task-1', 'task-2'], done: true })

    const recorded = recordTimelineEvent.mock.calls.map(([event]) => `${event.entityType}:${event.entityId}:${event.type}`)
    expect(recorded.sort()).toEqual([
      'contact:contact-1:task.completed',
      'deal:deal-1:task.completed',
      'task:task-1:task.completed',
      'task:task-2:task.completed',
    ])
  })

  it('reorders only editable tasks but still rejects completing a foreign task', async () => {
    hasPermissionForAuth.mockResolvedValue(false)
    taskFindMany.mockResolvedValue([
      { id: 'foreign', ownerId: 'user-2', assignees: [], isDone: false },
      { id: 'mine', ownerId: 'user-1', assignees: [], isDone: false },
    ])

    const reordered = await patch({ ids: ['foreign', 'mine'], reorder: true, reorderOffset: 100 })
    expect(await reordered.json()).toEqual({ count: 1 })
    expect(taskUpdateMany.mock.calls.map(([args]) => [args.where.id, args.data])).toEqual([['mine', { sortOrder: 101 }]])

    taskUpdateMany.mockClear()
    expect((await patch({ ids: ['foreign', 'mine'], done: true })).status).toBe(403)
    expect(taskUpdateMany).not.toHaveBeenCalled()
  })

  it('says how many tasks fit in one request instead of a general error', async () => {
    const tooMany = await patch({ ids: Array.from({ length: 101 }, (_, index) => `task-${index}`), done: true })
    expect(tooMany.status).toBe(400)
    expect((await tooMany.json()).error).toBe("Bir martada ko'pi bilan 100 ta vazifani tanlash mumkin")

    expect((await (await patch({ ids: [], done: true })).json()).error).toBe("So'rov ma'lumotlari noto'g'ri")
    expect(taskFindMany).not.toHaveBeenCalled()
  })

  it('skips tasks that are already in the requested state', async () => {
    taskFindMany.mockResolvedValue([
      { id: 'task-1', ownerId: 'user-1', isDone: true },
    ])

    const req = new NextRequest('http://localhost:3000/api/tasks/bulk', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': 'token',
      },
      body: JSON.stringify({
        ids: ['task-1'],
        done: true,
      }),
    })

    const { PATCH } = await import('@/app/api/tasks/bulk/route')
    const response = await PATCH(req)

    expect(response.status).toBe(200)
    expect(taskUpdateMany).not.toHaveBeenCalled()
    expect(emitEvent).not.toHaveBeenCalled()
  })
})
