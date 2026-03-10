import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import type { Role } from '@prisma/client'

const workflowFindFirst = vi.fn()
const workflowFindMany = vi.fn()
const workflowCreate = vi.fn()
const workflowUpdate = vi.fn()
const workflowDelete = vi.fn()
const workflowFindUnique = vi.fn()
const workflowNodeFindMany = vi.fn()
const workflowNodeDeleteMany = vi.fn()
const workflowNodeCreateMany = vi.fn()

type WorkflowPrismaMock = {
  workflow: {
    findFirst: typeof workflowFindFirst
    findMany: typeof workflowFindMany
    create: typeof workflowCreate
    update: typeof workflowUpdate
    delete: typeof workflowDelete
    findUnique: typeof workflowFindUnique
  }
  workflowNode: {
    findMany: typeof workflowNodeFindMany
    deleteMany: typeof workflowNodeDeleteMany
    createMany: typeof workflowNodeCreateMany
  }
  $transaction: <T>(callback: (tx: WorkflowPrismaMock) => Promise<T>) => Promise<T>
}

const prismaMock: WorkflowPrismaMock = {
  workflow: {
    findFirst: workflowFindFirst,
    findMany: workflowFindMany,
    create: workflowCreate,
    update: workflowUpdate,
    delete: workflowDelete,
    findUnique: workflowFindUnique,
  },
  workflowNode: {
    findMany: workflowNodeFindMany,
    deleteMany: workflowNodeDeleteMany,
    createMany: workflowNodeCreateMany,
  },
  $transaction: async <T>(callback: (tx: WorkflowPrismaMock) => Promise<T>) => callback(prismaMock),
}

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
    userAgent: 'test',
    expiresAt: new Date(Date.now() + 60_000),
  },
})

vi.mock('@/lib/server/db', () => ({
  prisma: prismaMock,
}))

vi.mock('@/lib/server/permissions', () => ({
  hasResourceActionForAuth: vi.fn(() => Promise.resolve(true)),
}))

vi.mock('@/lib/server/rate-limit', () => ({
  rateLimit: vi.fn(() => Promise.resolve({ isAllowed: true, retryAfter: 0 })),
  getIP: vi.fn(() => '127.0.0.1'),
  resolveRateLimitOnError: vi.fn((strategy: 'allow' | 'deny' | 'memory-fallback') => strategy),
}))

vi.mock('@/lib/server/api-handler', () => ({
  withAuth: vi.fn((handler: (req: NextRequest, auth: ReturnType<typeof createMockAuth>) => Promise<Response>) =>
    async (req: NextRequest) => handler(req, createMockAuth())
  ),
}))

describe('Workflows API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    workflowFindFirst.mockResolvedValue({
      id: 'wf-1',
      workspaceId: 'ws-1',
      isActive: true,
    })
    workflowFindMany.mockResolvedValue([])
    workflowCreate.mockResolvedValue({ id: 'wf-1' })
    workflowFindUnique.mockResolvedValue({ id: 'wf-1', nodes: [] })
    workflowUpdate.mockResolvedValue({ id: 'wf-1', nodes: [] })
    workflowDelete.mockResolvedValue({ id: 'wf-1' })
    workflowNodeFindMany.mockResolvedValue([])
    workflowNodeDeleteMany.mockResolvedValue({ count: 0 })
    workflowNodeCreateMany.mockResolvedValue({ count: 0 })
  })

  it('rejects active workflow creation without nodes', async () => {
    const req = new NextRequest('http://localhost:3000/api/workflows', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Workflow',
        trigger: { type: 'deal_created' },
        isActive: true,
        nodes: [],
      }),
      headers: { 'Content-Type': 'application/json' },
    })

    const { POST } = await import('@/app/api/workflows/route')
    const response = await POST(req)

    expect(response.status).toBe(400)
  })

  it('rejects workflow node cycles', async () => {
    const req = new NextRequest('http://localhost:3000/api/workflows', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Workflow',
        trigger: { type: 'deal_created' },
        isActive: true,
        nodes: [
          {
            id: 'node-1',
            type: 'send_notification',
            config: { title: 'Test', message: 'Hello' },
            position: { x: 0, y: 0 },
            nextNodes: ['node-1'],
          },
        ],
      }),
      headers: { 'Content-Type': 'application/json' },
    })

    const { POST } = await import('@/app/api/workflows/route')
    const response = await POST(req)

    expect(response.status).toBe(400)
  })

  it('rejects activating workflow with incomplete existing nodes', async () => {
    workflowNodeFindMany.mockResolvedValue([
      {
        id: 'node-1',
        type: 'send_email',
        config: { subject: 'Hello' },
        position: { x: 0, y: 0 },
        nextNodes: [],
      },
    ])

    const req = new NextRequest('http://localhost:3000/api/workflows?id=wf-1', {
      method: 'PATCH',
      body: JSON.stringify({ isActive: true }),
      headers: { 'Content-Type': 'application/json' },
    })

    const { PATCH } = await import('@/app/api/workflows/route')
    const response = await PATCH(req)

    expect(response.status).toBe(400)
  })
})
