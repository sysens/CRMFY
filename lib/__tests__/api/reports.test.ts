import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

import { hasResourceActionForAuth } from '@/lib/server/permissions'

const create = vi.fn()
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
vi.mock('@/lib/server/services', () => ({ reportService: { create, update, delete: remove } }))

async function send(method: 'POST' | 'PATCH' | 'DELETE', body?: unknown) {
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

  it('does not save a report about records the caller may not see', async () => {
    const mayUse = vi.mocked(hasResourceActionForAuth)
    mayUse.mockImplementation(async (_auth, resource) => resource !== 'deals')
    create.mockResolvedValue({ id: 'report-2' })
    update.mockResolvedValue({ id: 'report-1' })
    const report = (entity: string) => ({ name: 'Oylik', type: 'TABLE', config: { entity } })

    for (const method of ['POST', 'PATCH'] as const) {
      const response = await send(method, report('deals'))
      expect(response.status).toBe(403)
      expect((await response.json()).error).toContain("ko'rish huquqingiz yo'q")
    }
    expect(create).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()

    expect((await send('POST', report('contacts'))).status).toBe(201)
    expect((await send('PATCH', { name: 'Oylik' })).status).toBe(200)
    mayUse.mockImplementation(async () => true)
  })

  it('explains in Uzbek which field is too long', async () => {
    const response = await send('PATCH', { name: 'a'.repeat(101) })

    expect(response.status).toBe(400)
    expect((await response.json()).error).toBe('Hisobot nomi 100 ta belgidan oshmasligi kerak')
    expect(update).not.toHaveBeenCalled()
  })
})
