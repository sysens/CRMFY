import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

import { GET } from '../route'

vi.mock('@/lib/server/auth', () => ({
  getAuth: vi.fn(),
}))

vi.mock('@/lib/swagger/openapi-spec', () => ({
  openApiSpec: { openapi: '3.1.0', info: { title: 'CRMFY API', version: '1.0.0' } },
}))

import { getAuth } from '@/lib/server/auth'

const mockGetAuth = vi.mocked(getAuth)

describe('GET /api/docs', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.unstubAllEnvs()
  })

  it('returns unauthorized for anonymous requests in production', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    mockGetAuth.mockResolvedValue(null)

    const response = await GET(new NextRequest('https://crmfy.uz/api/docs'))

    expect(response.status).toBe(401)
  })

  it('returns docs for workspace admin in production', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    mockGetAuth.mockResolvedValue({
      workspace: { id: 'ws_1', name: 'Workspace' },
      user: { id: 'u_1', isAdmin: false },
      membership: { role: 'admin' },
    } as Awaited<ReturnType<typeof getAuth>>)

    const response = await GET(new NextRequest('https://crmfy.uz/api/docs'))
    const payload = await response.json()

    expect(response.status).toBe(200)
    expect(payload).toEqual(
      expect.objectContaining({
        openapi: '3.1.0',
      })
    )
  })
})
