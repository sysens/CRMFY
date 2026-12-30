import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const update = vi.fn()
const remove = vi.fn()
const auth = { user: { id: 'user-1', isAdmin: false }, workspace: { id: 'ws-1' }, member: { role: 'custom' } }

vi.mock('@/lib/server/api-handler', () => ({
  withAuth: (handler: (req: NextRequest, auth: unknown) => Promise<Response>) => (req: NextRequest) =>
    handler(req, auth),
}))
vi.mock('@/lib/server/db', () => ({ prisma: {} }))
vi.mock('@/lib/server/permissions', () => ({
  hasPermissionForAuth: vi.fn(async () => true),
  hasResourceActionForAuth: vi.fn(async () => true),
}))
vi.mock('@/lib/server/services', () => ({ reportService: { update, delete: remove } }))

async function send(method: 'PATCH' | 'DELETE', body?: unknown) {
  const route = await import('@/app/api/reports/route')
  const request = new NextRequest('http://localhost/api/reports?id=report-1', {
    method,
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  return (route[method] as unknown as (req: NextRequest) => Promise<Response>)(request)
}

describe('reports API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    auth.member.role = 'custom'
  })

  it('stores a changed report type and passes the admin flag of the caller', async () => {
    update.mockResolvedValue({ id: 'report-1' })
    remove.mockResolvedValue(true)

    expect((await send('PATCH', { name: 'Oylik', type: 'CHART' })).status).toBe(200)
    expect(update).toHaveBeenCalledWith(
      'report-1',
      'ws-1',
      'user-1',
      expect.objectContaining({ name: 'Oylik', type: 'CHART' }),
      false
    )

    auth.member.role = 'admin'
    expect((await send('DELETE')).status).toBe(200)
    expect(remove).toHaveBeenCalledWith('report-1', 'ws-1', 'user-1', true)
  })

  it('explains in Uzbek which field is too long', async () => {
    const response = await send('PATCH', { name: 'a'.repeat(101) })

    expect(response.status).toBe(400)
    expect((await response.json()).error).toBe('Hisobot nomi 100 ta belgidan oshmasligi kerak')
    expect(update).not.toHaveBeenCalled()
  })
})
