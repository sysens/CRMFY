import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const deleteMany = vi.fn()
const hasPermissionForAuth = vi.fn()
const bumpDashboardCacheVersion = vi.fn()

vi.mock('@/lib/server/api-handler', () => ({
  withAuth: (handler: (req: NextRequest, auth: unknown) => Promise<Response>) => (req: NextRequest) =>
    handler(req, { user: { id: 'user-1' }, workspace: { id: 'ws-1' } }),
}))
vi.mock('@/lib/server/db', () => ({ prisma: { marketingSpend: { deleteMany } } }))
vi.mock('@/lib/server/permissions', () => ({ hasPermissionForAuth }))
vi.mock('@/lib/server/cache', () => ({ bumpDashboardCacheVersion }))
vi.mock('@/lib/server/services/analytics/workspace-time-zone', () => ({
  getWorkspaceDefaultCurrency: vi.fn(),
}))

async function deleteSpend(query: string) {
  const { DELETE } = await import('@/app/api/marketing-spend/route')
  const request = new NextRequest(`http://localhost/api/marketing-spend${query}`, { method: 'DELETE' })
  return (DELETE as unknown as (req: NextRequest) => Promise<Response>)(request)
}

describe('POST /api/marketing-spend', () => {
  it('names the field that has to be corrected', async () => {
    hasPermissionForAuth.mockResolvedValue(true)
    const { POST } = await import('@/app/api/marketing-spend/route')
    const request = new NextRequest('http://localhost/api/marketing-spend', {
      method: 'POST',
      body: JSON.stringify({
        utmSource: '  ',
        amountCents: 100,
        periodStart: '2026-12-01T00:00:00.000Z',
        periodEnd: '2026-12-31T23:59:59.999Z',
      }),
    })

    const response = await (POST as unknown as (req: NextRequest) => Promise<Response>)(request)

    expect(response.status).toBe(400)
    expect((await response.json()).error).toBe('Manba (utmSource) majburiy')
  })
})

describe('DELETE /api/marketing-spend', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    hasPermissionForAuth.mockResolvedValue(true)
  })

  it('removes an entry of this workspace only and refreshes the ROI cache', async () => {
    deleteMany.mockResolvedValue({ count: 1 })

    const response = await deleteSpend('?id=spend-1')

    expect(response.status).toBe(200)
    expect(deleteMany).toHaveBeenCalledWith({ where: { id: 'spend-1', workspaceId: 'ws-1' } })
    expect(bumpDashboardCacheVersion).toHaveBeenCalledWith('ws-1')
  })

  it('answers 404 for a missing entry, 400 without id and 403 without permission', async () => {
    deleteMany.mockResolvedValue({ count: 0 })
    expect((await deleteSpend('?id=other-workspace')).status).toBe(404)
    expect((await deleteSpend('')).status).toBe(400)

    hasPermissionForAuth.mockResolvedValue(false)
    expect((await deleteSpend('?id=spend-1')).status).toBe(403)

    expect(deleteMany).toHaveBeenCalledTimes(1)
    expect(bumpDashboardCacheVersion).not.toHaveBeenCalled()
  })
})
