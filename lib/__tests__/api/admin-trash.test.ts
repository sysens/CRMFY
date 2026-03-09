import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/server/auth', () => ({
  getAuth: vi.fn(),
}))

vi.mock('@/lib/server/db', () => ({
  prisma: {
    contact: { findMany: vi.fn(() => Promise.resolve([])) },
    deal: { findMany: vi.fn(() => Promise.resolve([])) },
    task: { findMany: vi.fn(() => Promise.resolve([])) },
    pipeline: { findMany: vi.fn(() => Promise.resolve([])) },
    stage: { findMany: vi.fn(() => Promise.resolve([])) },
    webform: { findMany: vi.fn(() => Promise.resolve([])) },
    note: { findMany: vi.fn(() => Promise.resolve([])) },
    lead: {
      findMany: vi.fn(() =>
        Promise.resolve([
          {
            id: 'lead-1',
            name: 'Lead One',
            deletedAt: new Date('2026-03-01T00:00:00.000Z'),
          },
        ])
      ),
    },
  },
}))

describe('Admin trash route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('includes soft-deleted leads for workspace admins', async () => {
    const { getAuth } = await import('@/lib/server/auth')
    vi.mocked(getAuth).mockResolvedValue({
      user: { id: 'user-1', email: 'user@test.com', name: 'User', isAdmin: false },
      workspace: { id: 'ws-1', name: 'Workspace' },
      membership: { role: 'admin', workspaceId: 'ws-1', userId: 'user-1' },
      session: { id: 'sess-1', userId: 'user-1', workspaceId: 'ws-1' },
    } as never)

    const req = new NextRequest('http://localhost:3000/api/admin/trash')
    const { GET } = await import('@/app/api/admin/trash/route')
    const response = await GET(req)
    const data = await response.json()

    expect(response.status).toBe(200)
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
})
