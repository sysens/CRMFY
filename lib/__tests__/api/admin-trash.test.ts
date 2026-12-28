import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/server/auth', () => ({
  getAuth: vi.fn(),
}))

const emptyModel = () => ({
  findMany: vi.fn(() => Promise.resolve([])),
  count: vi.fn(() => Promise.resolve(0)),
})

vi.mock('@/lib/server/db', () => ({
  prisma: {
    contact: emptyModel(),
    deal: emptyModel(),
    task: emptyModel(),
    pipeline: emptyModel(),
    stage: emptyModel(),
    webform: emptyModel(),
    note: emptyModel(),
    lead: {
      findMany: vi.fn(() =>
        Promise.resolve([
          {
            id: 'lead-1',
            name: 'Lead One',
            title: null,
            deletedAt: new Date('2026-03-01T00:00:00.000Z'),
          },
        ])
      ),
      count: vi.fn(() => Promise.resolve(1)),
    },
  },
}))

async function mockAdminAuth() {
  const { getAuth } = await import('@/lib/server/auth')
  vi.mocked(getAuth).mockResolvedValue({
    user: { id: 'user-1', email: 'user@test.com', name: 'User', isAdmin: false },
    workspace: { id: 'ws-1', name: 'Workspace' },
    membership: { role: 'admin', workspaceId: 'ws-1', userId: 'user-1' },
    session: { id: 'sess-1', userId: 'user-1', workspaceId: 'ws-1' },
  } as never)
}

describe('Admin trash route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('includes soft-deleted leads for workspace admins', async () => {
    await mockAdminAuth()

    const req = new NextRequest('http://localhost:3000/api/admin/trash')
    const { GET } = await import('@/app/api/admin/trash/route')
    const response = await GET(req)
    const data = await response.json()

    expect(response.status).toBe(200)
    expect(data.total).toBe(1)
    expect(data.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'lead-1',
          type: 'lead',
          displayName: 'Lead One',
        }),
      ])
    )
  })

  it('paginates a single type in SQL (skip/take) instead of loading the whole table', async () => {
    await mockAdminAuth()
    const { prisma } = await import('@/lib/server/db')
    vi.mocked(prisma.deal.count).mockResolvedValueOnce(120 as never)

    const req = new NextRequest('http://localhost:3000/api/admin/trash?type=deal&page=3&limit=20')
    const { GET } = await import('@/app/api/admin/trash/route')
    const response = await GET(req)
    const data = await response.json()

    expect(response.status).toBe(200)
    expect(data.total).toBe(120)
    expect(data.totalPages).toBe(6)
    expect(prisma.deal.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 40, take: 20 })
    )
    expect(prisma.contact.findMany).not.toHaveBeenCalled()
  })

  it('caps per-table fetches to page*limit rows in "all" mode', async () => {
    await mockAdminAuth()
    const { prisma } = await import('@/lib/server/db')
    vi.mocked(prisma.contact.count).mockResolvedValueOnce(500 as never)

    const req = new NextRequest('http://localhost:3000/api/admin/trash?page=2&limit=10')
    const { GET } = await import('@/app/api/admin/trash/route')
    const response = await GET(req)

    expect(response.status).toBe(200)
    expect(prisma.contact.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 0, take: 20 })
    )
    // Tables with zero matching rows are not queried at all.
    expect(prisma.task.findMany).not.toHaveBeenCalled()
  })
})
