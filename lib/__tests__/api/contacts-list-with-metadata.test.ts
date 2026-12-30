import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

interface MockAuthenticatedContext {
  user: { id: string; email: string; name: string }
  workspace: { id: string; name: string; hasBranches: boolean; structureMode: "FLAT" | "DEPARTMENT_ONLY" | "BRANCH_DEPARTMENT" | "CUSTOM"; autoAssignLeads: boolean; createdAt: Date }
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
  user: { id: 'user-1', email: 'user-1@test.com', name: 'User One' },
  workspace: {
    id: 'ws-1',
    name: 'Workspace',
    hasBranches: false,
    structureMode: 'FLAT',
    autoAssignLeads: false,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  },
  member: { role: 'custom', workspaceId: 'ws-1', userId: 'user-1', branchId: null, departmentId: null, orgUnitId: 'org-root', permissions: [] },
  membership: { role: 'custom', workspaceId: 'ws-1', userId: 'user-1', branchId: null, departmentId: null, orgUnitId: 'org-root', permissions: [] },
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

vi.mock('@/lib/server/permissions', () => ({
  hasPermissionForAuth: vi.fn(() => Promise.resolve(false)),
  hasResourceActionForAuth: vi.fn(() => Promise.resolve(true)),
}))

vi.mock('@/lib/server/db', () => ({
  prisma: {
    contact: {
      count: vi.fn(() => Promise.resolve(0)),
      findMany: vi.fn(() => Promise.resolve([])),
    },
    leadSource: {
      findMany: vi.fn(() => Promise.resolve([])),
    },
    workspaceMember: {
      findMany: vi.fn(() => Promise.resolve([])),
    },
    customFieldValue: {
      findMany: vi.fn(() => Promise.resolve([])),
    },
    customFieldDefinition: {
      findMany: vi.fn(() => Promise.resolve([])),
    },
  },
}))

vi.mock('@/lib/server/service-types', () => ({
  getServiceTypeByKey: vi.fn(() => Promise.resolve(null)),
}))

vi.mock('@/lib/server/lead-sources', () => ({
  slugifyLeadSource: vi.fn((value: string) => value.toLowerCase()),
}))

const routeModulePromise = import('@/app/api/contacts/list-with-metadata/route')

describe('Contacts list-with-metadata route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('rejects another owner filter when contacts:view_all is missing', async () => {
    const req = new NextRequest('http://localhost:3000/api/contacts/list-with-metadata?ownerId=user-2')

    const { GET } = await routeModulePromise
    const response = await GET(req)

    expect(response.status).toBe(403)
  })

  it('returns the randevu numbers the contact window shows', async () => {
    const { prisma } = await import('@/lib/server/db')
    const { GET } = await routeModulePromise
    await GET(new NextRequest('http://localhost:3000/api/contacts/list-with-metadata'))

    expect(vi.mocked(prisma.contact.findMany).mock.calls[0]![0]?.select).toMatchObject({
      randevuRegistrationNumber: true,
      randevuDocumentNumber: true,
    })
  })
})
