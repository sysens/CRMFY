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
const createAuditLog = vi.fn()
const emitEvent = vi.fn()

vi.mock('@/lib/server/db', () => ({
  prisma: {
    task: {
      findMany: taskFindMany,
      updateMany: taskUpdateMany,
    },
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
  hasPermissionForAuth: vi.fn(() => Promise.resolve(true)),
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
}))

vi.mock('@/lib/server/cache', () => ({
  bumpDashboardCacheVersion: vi.fn(() => Promise.resolve()),
}))

describe('Tasks bulk API', () => {
  beforeEach(() => {
    vi.clearAllMocks()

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
