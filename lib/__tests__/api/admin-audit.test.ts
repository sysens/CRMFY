import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

interface MockAuthenticatedContext {
  user: { id: string; email: string; name: string; isAdmin: boolean }
  workspace: { id: string; name: string; hasBranches: boolean; autoAssignLeads: boolean; structureMode: "FLAT" | "DEPARTMENT_ONLY" | "BRANCH_DEPARTMENT" | "CUSTOM" }
  member: { role: 'admin' | 'custom'; workspaceId: string; userId: string; branchId: string | null; departmentId: string | null; orgUnitId: string | null; permissions: string[] }
  membership: { role: 'admin' | 'custom'; workspaceId: string; userId: string; branchId: string | null; departmentId: string | null; orgUnitId: string | null; permissions: string[] }
  session: {
    id: string
    userId: string
    workspaceId: string
    ipAddress: string
    userAgent: string
    expiresAt: Date
  }
  db: Record<string, never>
}

const mockAuth: MockAuthenticatedContext = {
  user: { id: 'user-1', email: 'user@test.com', name: 'User', isAdmin: false },
  workspace: { id: 'ws-1', name: 'Workspace', hasBranches: false, autoAssignLeads: false, structureMode: 'FLAT' },
  member: { role: 'admin', workspaceId: 'ws-1', userId: 'user-1', branchId: null, departmentId: null, orgUnitId: 'org-root', permissions: [] },
  membership: { role: 'admin', workspaceId: 'ws-1', userId: 'user-1', branchId: null, departmentId: null, orgUnitId: 'org-root', permissions: [] },
  session: {
    id: 'sess-1',
    userId: 'user-1',
    workspaceId: 'ws-1',
    ipAddress: '127.0.0.1',
    userAgent: 'vitest',
    expiresAt: new Date('2026-12-31T00:00:00.000Z'),
  },
  db: {},
}

vi.mock('@/lib/server/api-handler', () => ({
  withAuth: (
    handler: (req: NextRequest, auth: MockAuthenticatedContext, params: Record<string, never>) => Promise<NextResponse>
  ) => {
    return (req: NextRequest) => handler(req, mockAuth, {})
  },
}))

vi.mock('@/lib/server/db', () => ({
  prisma: {
    $transaction: vi.fn(() =>
      Promise.resolve([
        1,
        [
          {
            id: 'audit-1',
            action: 'UPDATE',
            entityType: 'contact',
            entityId: 'contact-1',
            payload: { secret: 'hidden' },
            ipAddress: '127.0.0.1',
            createdAt: new Date('2026-03-09T10:00:00.000Z'),
            user: { name: 'User', email: 'user@test.com' },
          },
        ],
      ])
    ),
    auditLog: {
      count: vi.fn(() => Promise.resolve(1)),
      findMany: vi.fn(() =>
        Promise.resolve([
          {
            id: 'audit-1',
            action: 'UPDATE',
            entityType: 'contact',
            entityId: 'contact-1',
            payload: { secret: 'hidden' },
            ipAddress: '127.0.0.1',
            createdAt: new Date('2026-03-09T10:00:00.000Z'),
            user: { name: 'User', email: 'user@test.com' },
          },
        ])
      ),
    },
  },
}))

describe('Admin audit route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('allows workspace admins even when they are not global admins', async () => {
    const req = new NextRequest('http://localhost:3000/api/admin/audit')
    const { GET } = await import('@/app/api/admin/audit/route')
    const response = await GET(req)
    const data = await response.json()

    expect(response.status).toBe(200)
    expect(data.total).toBe(1)
    expect(data.logs[0].payload.secret).toBe('[REDACTED]')
  }, 15_000)

  it('matches dotted action names and exports that were stored as READ', async () => {
    const { prisma } = await import('@/lib/server/db')
    const { GET } = await import('@/app/api/admin/audit/route')

    await GET(new NextRequest('http://localhost:3000/api/admin/audit?action=CREATE'))
    expect(prisma.auditLog.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {
          workspaceId: 'ws-1',
          OR: [{ action: 'CREATE' }, { action: { endsWith: '.CREATE', mode: 'insensitive' } }],
        },
      })
    )

    await GET(new NextRequest('http://localhost:3000/api/admin/audit?action=EXPORT'))
    expect(prisma.auditLog.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ OR: expect.arrayContaining([{ action: 'EXPORT' }, { action: 'READ' }]) }),
      })
    )
  })
})
