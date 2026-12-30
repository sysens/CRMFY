import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/server/auth', () => ({ getAuth: vi.fn(), switchWorkspace: vi.fn() }))
vi.mock('@/lib/server/csrf', () => ({
  validateCsrfToken: vi.fn(async () => ({ valid: true })),
  isMutatingMethod: (method: string) => method !== 'GET',
}))
vi.mock('@/lib/server/db', () => ({
  prisma: { workspaceMember: { findMany: vi.fn() } },
  getIsolatedPrisma: vi.fn(() => ({})),
  runWithDbRequestScope: (_scope: unknown, callback: () => unknown) => callback(),
}))

import { getAuth, switchWorkspace } from '@/lib/server/auth'
import { prisma } from '@/lib/server/db'
import { GET, POST } from '../route'

const post = (body: unknown) =>
  POST(new NextRequest('http://localhost:3000/api/me/workspaces', { method: 'POST', body: JSON.stringify(body) }))

describe('/api/me/workspaces', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getAuth).mockResolvedValue({
      session: { id: 'live-session' },
      user: { id: 'user-1' },
      workspace: { id: 'ws-1', name: 'Birinchi' },
      membership: { workspaceId: 'ws-1', userId: 'user-1', role: 'custom' },
    } as never)
  })

  it('lists every workspace of the user in join order', async () => {
    const workspaces = [{ id: 'ws-1', name: 'Birinchi' }, { id: 'ws-2', name: 'Ikkinchi' }]
    vi.mocked(prisma.workspaceMember.findMany).mockResolvedValue(workspaces.map((workspace) => ({ workspace })) as never)

    const res = await GET(new NextRequest('http://localhost:3000/api/me/workspaces'))

    expect(await res.json()).toEqual({ currentWorkspaceId: 'ws-1', workspaces })
    expect(prisma.workspaceMember.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'user-1' }, orderBy: { createdAt: 'asc' } })
    )
  })

  it('switches the current session to another workspace of the user', async () => {
    vi.mocked(switchWorkspace).mockResolvedValue(true)

    const res = await post({ workspaceId: 'ws-2' })

    expect(res.status).toBe(200)
    expect(switchWorkspace).toHaveBeenCalledWith('live-session', 'ws-2', 'user-1')
  })

  it('returns 404 for a workspace the user does not belong to and 400 for a bad body', async () => {
    vi.mocked(switchWorkspace).mockResolvedValue(false)

    expect((await post({ workspaceId: 'foreign' })).status).toBe(404)
    expect((await post({})).status).toBe(400)
    expect(switchWorkspace).toHaveBeenCalledTimes(1)
  })
})
