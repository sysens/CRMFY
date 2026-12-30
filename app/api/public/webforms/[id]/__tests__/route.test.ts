import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

import { getAppUrlBase } from '@/lib/server/app-url'
import { getTurnstileConfigError, getTurnstileSiteConfig } from '@/lib/server/webforms/turnstile'

import { GET, OPTIONS } from '../route'

const { findUnique } = vi.hoisted(() => ({
  findUnique: vi.fn(),
}))

const {
  createWebformSubmissionCookieValue,
  createWebformSubmissionToken,
  getWebformSubmissionCookieName,
} = vi.hoisted(() => ({
  createWebformSubmissionCookieValue: vi.fn(() => 'cookie-value'),
  createWebformSubmissionToken: vi.fn(() => Promise.resolve('submission-token')),
  getWebformSubmissionCookieName: vi.fn((webformId: string) => `wf_submit_${webformId}`),
}))

vi.mock('@/lib/server/app-url', () => ({
  getAppUrlBase: vi.fn(() => 'http://localhost:3000'),
}))

vi.mock('@/lib/server/db', () => ({
  prisma: {
    webform: {
      findUnique,
    },
  },
}))

vi.mock('@/lib/server/webforms/turnstile', () => ({
  getTurnstileConfigError: vi.fn(() => null),
  getTurnstileSiteConfig: vi.fn(() => ({
    required: false,
    siteKey: null,
  })),
}))

vi.mock('@/lib/server/webforms/submission-token', () => ({
  createWebformSubmissionCookieValue,
  createWebformSubmissionToken,
  getWebformSubmissionCookieName,
}))

describe('GET /api/public/webforms/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('returns 404 for deleted webforms', async () => {
    findUnique.mockResolvedValue({
      id: 'wf_1',
      name: 'Deleted',
      fieldsJson: [],
      enabled: true,
      deletedAt: new Date(),
    })

    const req = new NextRequest('http://localhost:3000/api/public/webforms/wf_1', {
      headers: { origin: 'http://localhost:3000' },
    })

    const res = await GET(req, { params: Promise.resolve({ id: 'wf_1' }) })
    expect(res.status).toBe(404)
  })

  it('returns sanitized webform payload for active webforms', async () => {
    findUnique.mockResolvedValue({
      id: 'wf_2',
      name: 'Active form',
      fieldsJson: [{ key: 'name', label: 'Name', type: 'text', required: true }],
      enabled: true,
      deletedAt: null,
    })

    const req = new NextRequest('http://localhost:3000/api/public/webforms/wf_2', {
      headers: { origin: 'http://localhost:3000' },
    })

    const res = await GET(req, { params: Promise.resolve({ id: 'wf_2' }) })
    const data = await res.json()
    const setCookieHeader = res.headers.get('set-cookie')

    expect(res.status).toBe(200)
    expect(data.webform).toEqual({
      id: 'wf_2',
      name: 'Active form',
      fieldsJson: [{ key: 'name', label: 'Name', type: 'text', required: true }],
      enabled: true,
    })
    expect(typeof data.submissionToken).toBe('string')
    expect(setCookieHeader).toContain('wf_submit_wf_2=')
    expect(createWebformSubmissionCookieValue).toHaveBeenCalledTimes(1)
    expect(createWebformSubmissionToken).toHaveBeenCalledTimes(1)
  })

  it('rejects requests from external origins', async () => {
    const req = new NextRequest('http://localhost:3000/api/public/webforms/wf_3', {
      headers: { origin: 'https://evil.example' },
    })

    const res = await GET(req, { params: Promise.resolve({ id: 'wf_3' }) })

    expect(res.status).toBe(403)
    expect(findUnique).not.toHaveBeenCalled()
  })

  it('accepts same-origin requests resolved from referer', async () => {
    findUnique.mockResolvedValue({
      id: 'wf_4',
      name: 'Referer form',
      fieldsJson: [],
      enabled: true,
      deletedAt: null,
    })

    const req = new NextRequest('http://localhost:3000/api/public/webforms/wf_4', {
      headers: { referer: 'http://localhost:3000/webforms/wf_4' },
    })

    const res = await GET(req, { params: Promise.resolve({ id: 'wf_4' }) })

    expect(res.status).toBe(200)
  })

  const liveForm = { id: 'wf_5', name: 'Form', fieldsJson: [], enabled: true, deletedAt: null }
  const load = (headers: Record<string, string> = { origin: 'http://localhost:3000' }) =>
    GET(new NextRequest('http://localhost:3000/api/public/webforms/wf_5', { headers }), {
      params: Promise.resolve({ id: 'wf_5' }),
    })

  it('refuses to work without a configured app URL', async () => {
    vi.mocked(getAppUrlBase).mockReturnValueOnce('')

    const res = await load()

    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'APP_URL must be configured for public webforms' })
    expect(findUnique).not.toHaveBeenCalled()
  })

  it('does not hand out a token when the captcha is required but not configured', async () => {
    vi.mocked(getTurnstileConfigError).mockReturnValueOnce('captcha sozlanmagan')

    const res = await load()

    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: 'captcha sozlanmagan' })
    expect(createWebformSubmissionToken).not.toHaveBeenCalled()
  })

  it.each([
    ['no Origin and no Referer', {}],
    ['a malformed Referer', { referer: 'not a url' }],
    ['a sandboxed origin', { origin: 'null' }],
  ])('rejects a request with %s', async (_label, headers) => {
    const res = await load(headers as Record<string, string>)

    expect(res.status).toBe(403)
    expect(findUnique).not.toHaveBeenCalled()
  })

  it.each([
    ['missing', null],
    ['disabled', { ...liveForm, enabled: false }],
  ])('returns the same 404 for a %s form', async (_label, webform) => {
    findUnique.mockResolvedValue(webform)

    const res = await load()

    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'Webform not found or disabled' })
    expect(res.headers.get('access-control-allow-origin')).toBe('http://localhost:3000')
    expect(res.headers.get('set-cookie')).toBeNull()
    expect(createWebformSubmissionToken).not.toHaveBeenCalled()
  })

  it.each([
    ['true', true],
    ['false', false],
  ])('binds the token to an httpOnly cookie of this form (AUTH_COOKIE_SECURE=%s)', async (flag, secure) => {
    vi.stubEnv('AUTH_COOKIE_SECURE', flag)
    vi.stubEnv('TRUST_PROXY_HEADERS', 'true')
    vi.mocked(getTurnstileSiteConfig).mockReturnValueOnce({ required: true, siteKey: 'test-site-key' })
    findUnique.mockResolvedValue(liveForm)

    const res = await load({
      origin: 'http://localhost:3000',
      'user-agent': 'vitest-agent',
      'x-forwarded-for': '203.0.113.7',
    })

    expect(await res.json()).toMatchObject({
      verification: { turnstileRequired: true, turnstileSiteKey: 'test-site-key' },
      submissionToken: 'submission-token',
    })
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(createWebformSubmissionToken).toHaveBeenCalledWith(
      expect.objectContaining({
        webformId: 'wf_5',
        origin: 'http://localhost:3000',
        userAgent: 'vitest-agent',
        cookieValue: 'cookie-value',
        ipAddress: '203.0.113.7',
      })
    )
    expect(res.cookies.get('wf_submit_wf_5')).toMatchObject({
      value: 'cookie-value',
      httpOnly: true,
      sameSite: 'strict',
      path: '/api/public/webforms/wf_5',
      maxAge: 900,
    })
    expect(res.headers.get('set-cookie')?.includes('Secure')).toBe(secure)
  })
})

describe('OPTIONS /api/public/webforms/[id]', () => {
  const preflight = (origin: string) =>
    OPTIONS(new NextRequest('http://localhost:3000/api/public/webforms/wf_1', { method: 'OPTIONS', headers: { origin } }))

  it('allows only the app origin', async () => {
    const trusted = await preflight('http://localhost:3000')
    expect(trusted.status).toBe(200)
    expect(trusted.headers.get('access-control-allow-origin')).toBe('http://localhost:3000')
    expect(trusted.headers.get('vary')).toBe('Origin')

    const foreign = await preflight('https://evil.example')
    expect(foreign.status).toBe(403)
    expect(foreign.headers.get('access-control-allow-origin')).toBeNull()
  })

  it('reports a missing app URL', async () => {
    vi.mocked(getAppUrlBase).mockReturnValueOnce('')

    expect((await preflight('http://localhost:3000')).status).toBe(500)
  })
})
