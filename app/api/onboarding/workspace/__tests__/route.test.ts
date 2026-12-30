import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getAuth, switchWorkspace, tx } = vi.hoisted(() => ({
  getAuth: vi.fn(),
  switchWorkspace: vi.fn(async () => true),
  tx: {
    workspace: { create: vi.fn(async () => ({ id: 'ws-new' })) },
    workspaceMember: { create: vi.fn(async () => ({})) },
  },
}))

vi.mock('@/lib/server/auth', () => ({ getAuth, switchWorkspace }))
vi.mock('@/lib/server/csrf', () => ({ validateCsrfToken: vi.fn(async () => ({ valid: true })) }))
vi.mock('@/lib/server/db', () => ({
  prisma: { $transaction: vi.fn(async (run: (client: typeof tx) => Promise<unknown>) => run(tx)) },
}))
vi.mock('@/lib/server/custom-roles', () => ({ ensureWorkspaceAdminRole: vi.fn(async () => ({ id: 'role-1' })) }))
vi.mock('@/lib/server/workspace-provisioning', () => ({
  buildWorkspaceSettingsData: vi.fn(() => ({ industry: 'general' })),
  ensureIndustryDefaultPipeline: vi.fn(),
}))
vi.mock('@/lib/server/workspace-settings', () => ({ invalidateWorkspaceSettings: vi.fn() }))

import { POST } from '../route'

describe('POST /api/onboarding/workspace', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('yangi ish maydonini joriy sessiyaga switchWorkspace orqali ulaydi (Redis + DB)', async () => {
    getAuth.mockResolvedValue({ session: { id: 'session-1' }, user: { id: 'user-1' }, workspace: null, membership: null })

    const response = await POST(new NextRequest('http://localhost/api/onboarding/workspace', {
      method: 'POST',
      body: JSON.stringify({ name: 'Alfa Savdo' }),
    }))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ success: true, workspaceId: 'ws-new' })
    expect(switchWorkspace).toHaveBeenCalledWith('session-1', 'ws-new', 'user-1')
  })

  it("ish maydoni bor foydalanuvchida uni jimgina qayta nomlamaydi (soha va valyuta yo'qolardi)", async () => {
    getAuth.mockResolvedValue({
      session: { id: 'session-1' },
      user: { id: 'user-1' },
      workspace: { id: 'ws-1' },
      membership: { workspaceId: 'ws-1' },
    })

    const response = await POST(new NextRequest('http://localhost/api/onboarding/workspace', {
      method: 'POST',
      body: JSON.stringify({ name: 'Alfa Savdo', industry: 'retail', defaultCurrency: 'UZS' }),
    }))

    expect(response.status).toBe(409)
    expect(tx.workspace.create).not.toHaveBeenCalled()
    expect(switchWorkspace).not.toHaveBeenCalled()
  })
})
