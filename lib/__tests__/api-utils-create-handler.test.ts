import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const { getAuth, validateCsrfToken, runWithDbRequestScope } = vi.hoisted(() => ({
  getAuth: vi.fn(),
  validateCsrfToken: vi.fn(),
  runWithDbRequestScope: vi.fn((_scope: { workspaceId: string }, callback: () => Promise<unknown>) => callback()),
}))

vi.mock('@/lib/server/auth', () => ({ getAuth }))
vi.mock('@/lib/server/csrf', () => ({
  validateCsrfToken,
  isMutatingMethod: (method: string) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method.toUpperCase()),
}))
vi.mock('@/lib/server/db', () => ({ prisma: {}, runWithDbRequestScope }))
vi.mock('@/lib/server/logger', () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { createHandler } from '@/lib/server/api-utils'

const AUTH = {
  session: { id: 's1', userId: 'u1', workspaceId: 'ws-1', ipAddress: 'x', userAgent: 'y', expiresAt: new Date() },
  user: { id: 'u1', email: 'u@example.com', name: null, avatarUrl: null, isAdmin: false, createdAt: new Date() },
  workspace: { id: 'ws-1', name: 'WS', hasBranches: false, structureMode: 'FLAT', autoAssignLeads: false, createdAt: new Date() },
  membership: { workspaceId: 'ws-1', userId: 'u1', role: 'admin', branchId: null, departmentId: null },
}

describe('createHandler', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getAuth.mockResolvedValue(AUTH)
    validateCsrfToken.mockResolvedValue({ valid: true })
  })

  it('rejects mutating requests without a valid CSRF token', async () => {
    validateCsrfToken.mockResolvedValue({ valid: false, reason: 'missing_header' })
    const handler = vi.fn(async () => NextResponse.json({ ok: true }))
    const route = createHandler(handler)

    const res = await route(new NextRequest('http://localhost/api/utel/account', { method: 'POST' }))

    expect(res.status).toBe(403)
    expect(handler).not.toHaveBeenCalled()
  })

  it('does not require CSRF for GET requests', async () => {
    const handler = vi.fn(async () => NextResponse.json({ ok: true }))
    const route = createHandler(handler)

    const res = await route(new NextRequest('http://localhost/api/utel/account'))

    expect(res.status).toBe(200)
    expect(validateCsrfToken).not.toHaveBeenCalled()
  })

  it('runs the handler inside the workspace DB request scope', async () => {
    const handler = vi.fn(async () => NextResponse.json({ ok: true }))
    const route = createHandler(handler)

    const res = await route(new NextRequest('http://localhost/api/utel/account', { method: 'DELETE' }))

    expect(res.status).toBe(200)
    expect(runWithDbRequestScope).toHaveBeenCalledWith({ workspaceId: 'ws-1' }, expect.any(Function))
    expect(handler).toHaveBeenCalledOnce()
  })
})
