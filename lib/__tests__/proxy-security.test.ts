import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const { checkApiRateLimit, getIP } = vi.hoisted(() => ({
  checkApiRateLimit: vi.fn(),
  getIP: vi.fn(() => '198.51.100.7'),
}))

vi.mock('@/lib/server/rate-limit', () => ({
  checkApiRateLimit,
  getIP,
  getApiRateLimitId: (identifier: string, bucket = 'default') => `api:${bucket}:${identifier}`,
}))

vi.mock('@/lib/server/load-test-auth', () => ({
  isAuthorizedLoadTestRequest: vi.fn(() => false),
}))

import { proxy } from '@/proxy'

const VALID_SID = 'ab'.repeat(32)

function allow() {
  return { allowed: true, remaining: 10, resetAt: new Date() }
}

function buildRequest(pathname: string, sid?: string) {
  return new NextRequest(`https://crmfy.test${pathname}`, {
    headers: sid ? { cookie: `sid=${sid}` } : undefined,
  })
}

describe('proxy API rate limiting identity', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('NODE_ENV', 'production')
    checkApiRateLimit.mockResolvedValue(allow())
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('keys on IP when the sid cookie is not a well-formed session id', async () => {
    await proxy(buildRequest('/api/contacts', 'random-garbage-sid'))

    expect(checkApiRateLimit).toHaveBeenCalledTimes(1)
    expect(checkApiRateLimit.mock.calls[0]?.[0]).toBe('api:contacts:ip:198.51.100.7')
  })

  it('keys on IP when there is no sid cookie', async () => {
    await proxy(buildRequest('/api/public/webforms/abc'))

    expect(checkApiRateLimit.mock.calls[0]?.[0]).toBe('api:default:ip:198.51.100.7')
  })

  it('uses the sid bucket plus a coarser per-IP bucket for well-formed session ids', async () => {
    await proxy(buildRequest('/api/contacts', VALID_SID))

    const keys = checkApiRateLimit.mock.calls.map((call) => call[0])
    expect(keys).toEqual([`api:contacts:sid:${VALID_SID}`, 'api:ip-total:ip:198.51.100.7'])
    expect(checkApiRateLimit.mock.calls[1]?.[1]).toBe(1200)
  })

  it('returns 429 when the per-IP limit is exhausted even with rotating well-formed sids', async () => {
    checkApiRateLimit
      .mockResolvedValueOnce(allow())
      .mockResolvedValueOnce({ allowed: false, remaining: 0, resetAt: new Date(), retryAfter: 30 })

    const res = await proxy(buildRequest('/api/contacts', 'cd'.repeat(32)))

    expect(res.status).toBe(429)
    expect(res.headers.get('Retry-After')).toBe('30')
    expect((await res.json()).error).toBe("Juda ko'p so'rov yuborildi. 30 soniyadan keyin qayta urinib ko'ring.")
  })

  it('counts images and realtime auth apart from the shared bucket', async () => {
    await proxy(buildRequest('/api/media/storage?key=a', VALID_SID))
    await proxy(buildRequest('/api/pusher/auth', VALID_SID))

    const keys = checkApiRateLimit.mock.calls.map((call) => call[0])
    expect(keys).toContain(`api:media:sid:${VALID_SID}`)
    expect(keys).toContain(`api:pusher:sid:${VALID_SID}`)
  })
})

describe('proxy login redirect', () => {
  it('keeps the address the logged-out user opened', async () => {
    const res = await proxy(buildRequest('/deals?id=deal-1&view=list'))

    const location = new URL(res.headers.get('location') ?? '')
    expect(location.pathname).toBe('/login')
    expect(location.searchParams.get('returnUrl')).toBe('/deals?id=deal-1&view=list')
  })
})

describe('proxy content security policy', () => {
  it('lets public web forms load the Turnstile widget without allowing CRMFY to be framed', async () => {
    const res = await proxy(buildRequest('/webforms/abc'))
    const directives = new Map(
      (res.headers.get('Content-Security-Policy') ?? '').split('; ').map((directive) => {
        const [name, ...sources] = directive.split(' ')
        return [name, sources] as const
      })
    )

    for (const name of ['script-src', 'frame-src', 'child-src']) {
      expect(directives.get(name)).toContain('https://challenges.cloudflare.com')
    }
    expect(directives.get('frame-ancestors')).toEqual(["'none'"])
  })
})

describe('proxy public allowlist for self-authenticated routes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('NODE_ENV', 'development')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it.each([
    '/api/cron/process-queues',
    '/api/cron/cleanup',
    '/api/customer-portal/access-requests',
    '/api/customer-portal/profile',
    '/api/integrations/facebook/callback',
    '/api/integrations/instagram/callback',
    '/api/integrations/tiktok/callback',
    '/api/integrations/zernio/callback',
  ])('does not reject %s for a missing sid cookie', async (pathname) => {
    const res = await proxy(buildRequest(pathname))
    expect(res.status).not.toBe(401)
  })

  it.each([
    '/api/customer-portal/admin/access-requests',
    '/api/integrations/facebook/connect',
    '/api/contacts',
  ])('still requires a session cookie for %s', async (pathname) => {
    const res = await proxy(buildRequest(pathname))
    expect(res.status).toBe(401)
  })
})
