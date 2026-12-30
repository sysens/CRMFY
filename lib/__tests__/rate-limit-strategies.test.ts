import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { redisMock, loggerMock } = vi.hoisted(() => ({
  redisMock: {
    get: vi.fn(),
    del: vi.fn(),
    incr: vi.fn(),
    pexpire: vi.fn(),
    pttl: vi.fn(),
    zremrangebyscore: vi.fn(),
    zcard: vi.fn(),
    zrange: vi.fn(),
    zadd: vi.fn(),
  },
  loggerMock: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))

vi.mock('@/lib/server/redis', () => ({ redis: redisMock }))
vi.mock('@/lib/server/logger', () => ({ logger: loggerMock }))

// Oyna boshiga to'g'ri keladigan vaqt: resetAt aniq now + windowMs bo'ladi.
const NOW = Date.UTC(2026, 0, 1)
const MINUTE = 60_000

type OnError = 'allow' | 'deny' | 'memory-fallback'

// Modul holati (xotiradagi hisoblagich, timeout, authRateLimiter) import paytida qotadi.
async function loadRateLimit(env: Record<string, string | undefined> = {}) {
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value)
  vi.resetModules()
  return import('@/lib/server/rate-limit')
}

function failRedis() {
  for (const method of Object.values(redisMock)) method.mockRejectedValue(new Error('redis unavailable'))
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW })
  vi.resetAllMocks()
  redisMock.get.mockResolvedValue(null)
  redisMock.del.mockResolvedValue(1)
  redisMock.incr.mockResolvedValue(1)
  redisMock.pexpire.mockResolvedValue(1)
  redisMock.pttl.mockResolvedValue(MINUTE)
  redisMock.zremrangebyscore.mockResolvedValue(0)
  redisMock.zcard.mockResolvedValue(0)
  redisMock.zrange.mockResolvedValue([])
  redisMock.zadd.mockResolvedValue(1)

  for (const name of [
    'E2E_TEST_MODE',
    'E2E_RATE_LIMIT_NAMESPACE',
    'ALLOW_RATE_LIMIT_MEMORY_FALLBACK_IN_PRODUCTION',
    'REDIS_RATE_LIMIT_TIMEOUT_MS',
    'TRUST_PROXY_HEADERS',
    'TRUSTED_PROXY_HOPS',
    'TRUST_CLOUDFLARE',
    'TRUST_X_REAL_IP',
  ]) {
    vi.stubEnv(name, undefined)
  }
  vi.stubEnv('NODE_ENV', 'test')
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('resolveRateLimitOnError', () => {
  it.each<{
    name: string
    env: Record<string, string>
    strategy: OnError
    options?: { allowProductionMemoryFallback?: boolean }
    expected: OnError
  }>([
    { name: 'keeps memory fallback outside production', env: {}, strategy: 'memory-fallback', expected: 'memory-fallback' },
    { name: 'keeps deny outside E2E mode', env: {}, strategy: 'deny', expected: 'deny' },
    { name: 'relaxes deny in E2E mode', env: { E2E_TEST_MODE: '1' }, strategy: 'deny', expected: 'memory-fallback' },
    { name: 'does not treat other E2E values as E2E mode', env: { E2E_TEST_MODE: 'true' }, strategy: 'deny', expected: 'deny' },
    { name: 'turns memory fallback into deny in production', env: { NODE_ENV: 'production' }, strategy: 'memory-fallback', expected: 'deny' },
    {
      name: 'keeps memory fallback in production when the caller allows it',
      env: { NODE_ENV: 'production' },
      strategy: 'memory-fallback',
      options: { allowProductionMemoryFallback: true },
      expected: 'memory-fallback',
    },
    {
      name: 'keeps memory fallback in production when the env flag allows it',
      env: { NODE_ENV: 'production', ALLOW_RATE_LIMIT_MEMORY_FALLBACK_IN_PRODUCTION: 'true' },
      strategy: 'memory-fallback',
      expected: 'memory-fallback',
    },
    { name: 'keeps an explicit allow in production', env: { NODE_ENV: 'production' }, strategy: 'allow', expected: 'allow' },
  ])('$name', async ({ env, strategy, options, expected }) => {
    const { resolveRateLimitOnError } = await loadRateLimit(env)
    expect(resolveRateLimitOnError(strategy, options)).toBe(expected)
  })
})

describe('checkRateLimit', () => {
  it('starts the window on the first request only', async () => {
    const { checkRateLimit } = await loadRateLimit()
    const config = { windowMs: MINUTE, maxRequests: 3 }

    expect(await checkRateLimit('user-1', config)).toEqual({
      allowed: true,
      remaining: 2,
      resetAt: new Date(NOW + MINUTE),
    })
    expect(redisMock.incr).toHaveBeenCalledWith('ratelimit:user-1')
    expect(redisMock.pexpire).toHaveBeenCalledExactlyOnceWith('ratelimit:user-1', MINUTE)

    redisMock.get.mockResolvedValue('1')
    redisMock.incr.mockResolvedValue(2)
    expect((await checkRateLimit('user-1', config)).remaining).toBe(1)
    // Ikkinchi so'rov oynani uzaytirmasligi kerak.
    expect(redisMock.pexpire).toHaveBeenCalledTimes(1)
  })

  it.each([
    { name: 'one below the limit', current: '2', allowed: true, remaining: 0 },
    { name: 'exactly at the limit', current: '3', allowed: false, remaining: 0 },
    { name: 'a corrupted counter value', current: 'not-a-number', allowed: true, remaining: 2 },
  ])('decides on $name', async ({ current, allowed, remaining }) => {
    const { checkRateLimit } = await loadRateLimit()
    redisMock.get.mockResolvedValue(current)
    redisMock.incr.mockResolvedValue(3 - remaining)

    const result = await checkRateLimit('user-1', { windowMs: MINUTE, maxRequests: 3 })

    expect(result).toMatchObject({ allowed, remaining })
    expect(redisMock.incr).toHaveBeenCalledTimes(allowed ? 1 : 0)
  })

  it('reports the full window when the TTL lookup fails', async () => {
    const { checkRateLimit } = await loadRateLimit()
    redisMock.get.mockResolvedValue('3')
    redisMock.pttl.mockRejectedValue(new Error('redis unavailable'))

    expect(await checkRateLimit('user-1', { windowMs: MINUTE, maxRequests: 3 })).toEqual({
      allowed: false,
      remaining: 0,
      resetAt: new Date(NOW + MINUTE),
      retryAfter: 60,
    })
  })

  it('asks to retry in one second when the blocked key has just expired', async () => {
    const { checkRateLimit } = await loadRateLimit()
    redisMock.get.mockResolvedValue('3')
    redisMock.pttl.mockResolvedValue(-2)

    expect(await checkRateLimit('user-1', { windowMs: MINUTE, maxRequests: 3 })).toEqual({
      allowed: false,
      remaining: 0,
      resetAt: new Date(NOW),
      retryAfter: 1,
    })
    expect(redisMock.pexpire).not.toHaveBeenCalled()
  })

  it.each([
    { name: 'an explicit namespace', namespace: ' run-7 ', expected: 'login:e2e:run-7:user-1' },
    { name: 'the process id by default', namespace: '  ', expected: `login:e2e:pid-${process.pid}:user-1` },
  ])('isolates E2E counters by $name', async ({ namespace, expected }) => {
    const { checkRateLimit } = await loadRateLimit({ E2E_TEST_MODE: '1', E2E_RATE_LIMIT_NAMESPACE: namespace })
    await checkRateLimit('user-1', { windowMs: MINUTE, maxRequests: 3, keyPrefix: 'login' })
    expect(redisMock.incr).toHaveBeenCalledWith(expected)
  })

  it.each([
    { name: '250 ms by default', env: {}, timeoutMs: 250 },
    { name: '800 ms in production', env: { NODE_ENV: 'production' }, timeoutMs: 800 },
    { name: 'the configured value', env: { REDIS_RATE_LIMIT_TIMEOUT_MS: '40' }, timeoutMs: 40 },
  ])('stops waiting for a hanging Redis after $name', async ({ env, timeoutMs }) => {
    const { checkRateLimit } = await loadRateLimit(env)
    redisMock.get.mockReturnValue(new Promise(() => {}))
    const settled = vi.fn()

    const pending = checkRateLimit('user-1', { windowMs: MINUTE, maxRequests: 3, onError: 'allow' }).then(settled)
    await vi.advanceTimersByTimeAsync(timeoutMs - 1)
    expect(settled).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    await pending
    expect(settled).toHaveBeenCalledWith({ allowed: true, remaining: 3, resetAt: new Date(NOW + MINUTE) })
    expect(loggerMock.warn.mock.calls[0]?.[0]).toMatchObject({ err: new Error('redis_get_timeout') })
  })
})

describe.each(['checkRateLimit', 'checkRateLimitSliding'] as const)('%s without Redis', (limiterName) => {
  const resetAt = new Date(NOW + MINUTE)

  it.each<{ onError: OnError; expected: Record<string, unknown> }>([
    { onError: 'deny', expected: { allowed: false, remaining: 0, resetAt, retryAfter: 60 } },
    { onError: 'allow', expected: { allowed: true, remaining: 2, resetAt } },
    { onError: 'memory-fallback', expected: { allowed: true, remaining: 1, resetAt } },
  ])('applies the $onError strategy', async ({ onError, expected }) => {
    const limiter = (await loadRateLimit())[limiterName]
    failRedis()
    expect(await limiter('user-1', { windowMs: MINUTE, maxRequests: 2, onError })).toEqual(expected)
  })

  it('still enforces the limit in memory and opens again after the window', async () => {
    const limiter = (await loadRateLimit())[limiterName]
    failRedis()
    const attempt = () => limiter('user-1', { windowMs: MINUTE, maxRequests: 2 })

    expect((await attempt()).remaining).toBe(1)
    vi.setSystemTime(NOW + 10_500)
    expect(await attempt()).toEqual({ allowed: true, remaining: 0, resetAt })
    expect(await attempt()).toEqual({ allowed: false, remaining: 0, resetAt, retryAfter: 50 })
    // Boshqa foydalanuvchi bloklanmaydi.
    expect((await limiter('user-2', { windowMs: MINUTE, maxRequests: 2 })).allowed).toBe(true)

    vi.setSystemTime(NOW + MINUTE)
    expect(await attempt()).toEqual({ allowed: true, remaining: 1, resetAt: new Date(NOW + 2 * MINUTE) })
  })

  it('denies by default in production', async () => {
    const limiter = (await loadRateLimit({ NODE_ENV: 'production' }))[limiterName]
    failRedis()
    expect(await limiter('user-1', { windowMs: MINUTE, maxRequests: 2 })).toMatchObject({ allowed: false, retryAfter: 60 })
  })
})

describe('memory fallback cleanup', () => {
  it('keeps a blocked client blocked when a flood of other keys triggers the cleanup', async () => {
    const { checkRateLimit } = await loadRateLimit()
    failRedis()
    const blocked = { windowMs: 60 * MINUTE, maxRequests: 1 }
    await checkRateLimit('attacker', blocked)
    for (let i = 0; i <= 5000; i += 1) await checkRateLimit(`flood-${i}`, { windowMs: 1000, maxRequests: 1 })

    vi.setSystemTime(NOW + MINUTE)
    expect((await checkRateLimit('flood-0', { windowMs: 1000, maxRequests: 1 })).allowed).toBe(true)
    expect(await checkRateLimit('attacker', blocked)).toMatchObject({ allowed: false, retryAfter: 59 * 60 })
  })
})

describe('peekRateLimit', () => {
  it('treats a missing or corrupted counter as zero', async () => {
    const { peekRateLimit } = await loadRateLimit()
    const expected = { allowed: true, remaining: 5, resetAt: new Date(NOW + MINUTE) }

    expect(await peekRateLimit('user-1', { windowMs: MINUTE, maxRequests: 5 })).toEqual(expected)
    redisMock.get.mockResolvedValue('broken')
    expect(await peekRateLimit('user-1', { windowMs: MINUTE, maxRequests: 5 })).toEqual(expected)
    expect(redisMock.get).toHaveBeenCalledWith('ratelimit:user-1')
  })

  it.each([
    { windowMs: 15 * MINUTE, retryAfter: 60 },
    { windowMs: 10_000, retryAfter: 10 },
  ])('denies for at most one minute during a Redis outage (window $windowMs ms)', async ({ windowMs, retryAfter }) => {
    const { peekRateLimit } = await loadRateLimit()
    failRedis()
    expect(await peekRateLimit('user-1', { windowMs, maxRequests: 5, onError: 'deny' })).toEqual({
      allowed: false,
      remaining: 0,
      resetAt: new Date(NOW + retryAfter * 1000),
      retryAfter,
    })
  })

  it('lets the request through with the allow strategy', async () => {
    const { peekRateLimit } = await loadRateLimit()
    failRedis()
    expect(await peekRateLimit('user-1', { windowMs: MINUTE, maxRequests: 5, onError: 'allow' })).toEqual({
      allowed: true,
      remaining: 5,
      resetAt: new Date(NOW + MINUTE),
    })
  })

  it('reads the in-memory counter of checkRateLimit without changing it', async () => {
    const { checkRateLimit, peekRateLimit, resetRateLimit } = await loadRateLimit()
    failRedis()
    const config = { windowMs: MINUTE, maxRequests: 2 }

    expect((await peekRateLimit('user-1', config)).remaining).toBe(2)
    await checkRateLimit('user-1', config)
    expect((await peekRateLimit('user-1', config)).remaining).toBe(1)
    expect((await peekRateLimit('user-1', config)).remaining).toBe(1)
    await checkRateLimit('user-1', config)

    vi.setSystemTime(NOW + 20_000)
    expect(await peekRateLimit('user-1', config)).toEqual({
      allowed: false,
      remaining: 0,
      resetAt: new Date(NOW + MINUTE),
      retryAfter: 40,
    })

    // Redis o'chiq bo'lsa ham muvaffaqiyatli login xotiradagi blokni ochadi.
    await expect(resetRateLimit('user-1')).resolves.toBeUndefined()
    expect(redisMock.del).toHaveBeenCalledWith('ratelimit:user-1')
    expect(await peekRateLimit('user-1', config)).toMatchObject({ allowed: true, remaining: 2 })
  })

  it('ignores an expired in-memory block', async () => {
    const { checkRateLimit, peekRateLimit } = await loadRateLimit()
    failRedis()
    const config = { windowMs: MINUTE, maxRequests: 1 }
    await checkRateLimit('user-1', config)
    expect((await peekRateLimit('user-1', config)).allowed).toBe(false)

    vi.setSystemTime(NOW + MINUTE)
    expect(await peekRateLimit('user-1', config)).toMatchObject({ allowed: true, remaining: 1 })
  })
})

describe('checkRateLimitSliding', () => {
  it('drops old entries, records the request and refreshes the expiry', async () => {
    const { checkRateLimitSliding } = await loadRateLimit()
    redisMock.zcard.mockResolvedValue(1)

    expect(await checkRateLimitSliding('user-1', { windowMs: MINUTE, maxRequests: 3 })).toEqual({
      allowed: true,
      remaining: 1,
      resetAt: new Date(NOW + MINUTE),
    })
    const key = 'ratelimit:sliding:user-1'
    expect(redisMock.zremrangebyscore).toHaveBeenCalledWith(key, 0, NOW - MINUTE)
    expect(redisMock.zadd).toHaveBeenCalledWith(key, { score: NOW, member: expect.stringMatching(new RegExp(`^${NOW}-0`)) })
    expect(redisMock.pexpire).toHaveBeenCalledWith(key, MINUTE)
  })

  it.each([
    { name: 'the oldest request leaves the window', oldest: [{ member: 'a', score: NOW - 45_000 }], retryAfter: 15 },
    { name: 'the full window when no entry is returned', oldest: [], retryAfter: 60 },
    { name: 'the full window when the entry has no score', oldest: ['a'], retryAfter: 60 },
    { name: 'the full window when the score is not a number', oldest: [{ member: 'a', score: null }], retryAfter: 60 },
  ])('blocks until $name', async ({ oldest, retryAfter }) => {
    const { checkRateLimitSliding } = await loadRateLimit()
    redisMock.zcard.mockResolvedValue(3)
    redisMock.zrange.mockResolvedValue(oldest)

    expect(await checkRateLimitSliding('user-1', { windowMs: MINUTE, maxRequests: 3 })).toEqual({
      allowed: false,
      remaining: 0,
      resetAt: new Date(NOW + MINUTE),
      retryAfter,
    })
    // Rad etilgan so'rov yozilmaydi, aks holda blok cheksiz cho'ziladi.
    expect(redisMock.zadd).not.toHaveBeenCalled()
  })
})

describe('pre-configured limiters', () => {
  it('keeps media and API available but closes auth in production when Redis is down', async () => {
    const { apiRateLimiter, authRateLimiter, mediaRateLimiter } = await loadRateLimit({ NODE_ENV: 'production' })
    failRedis()

    expect(await mediaRateLimiter('user-1')).toMatchObject({ allowed: true, remaining: 29 })
    expect(await apiRateLimiter('user-1')).toMatchObject({ allowed: true, remaining: 99 })
    expect(await authRateLimiter('user-1')).toMatchObject({ allowed: false, retryAfter: 15 * 60 })
  })

  it.each([
    { name: 'default limits', args: [] as [], remaining: 99, windowMs: MINUTE },
    { name: 'a custom limit', args: [10] as [number], remaining: 9, windowMs: MINUTE },
    { name: 'a custom window', args: [100, 30] as [number, number], remaining: 99, windowMs: 30_000 },
  ])('checkApiRateLimit uses $name on the shared API key', async ({ args, remaining, windowMs }) => {
    const { checkApiRateLimit } = await loadRateLimit()
    expect((await checkApiRateLimit('user-1', ...args)).remaining).toBe(remaining)
    expect(redisMock.pexpire).toHaveBeenCalledWith('ratelimit:api:user-1', windowMs)
  })

  it('checkExportRateLimit blocks the eleventh export in a minute', async () => {
    const { checkExportRateLimit } = await loadRateLimit()
    redisMock.get.mockResolvedValue('9')
    redisMock.incr.mockResolvedValue(10)
    expect(await checkExportRateLimit('user-1')).toMatchObject({ allowed: true, remaining: 0 })
    redisMock.get.mockResolvedValue('10')
    expect(await checkExportRateLimit('user-1')).toMatchObject({ allowed: false, retryAfter: 60 })
    expect(redisMock.get).toHaveBeenLastCalledWith('ratelimit:export:user-1')
  })

  it('rateLimit reports the seconds until reset in the legacy shape', async () => {
    const { rateLimit } = await loadRateLimit()

    expect(await rateLimit({ key: 'upload', limit: 2 })).toEqual({
      isAllowed: true,
      remaining: 1,
      resetAt: new Date(NOW + MINUTE),
      reset: 60,
      retryAfter: undefined,
    })
    expect(redisMock.incr).toHaveBeenCalledWith('ratelimit:legacy:upload')

    redisMock.get.mockResolvedValue('2')
    redisMock.pttl.mockResolvedValue(4_200)
    expect(await rateLimit({ key: 'upload', limit: 2, windowSeconds: 10 })).toEqual({
      isAllowed: false,
      remaining: 0,
      resetAt: new Date(NOW + 4_200),
      reset: 5,
      retryAfter: 5,
    })
  })

  it('sends Retry-After only for a blocked request', async () => {
    const { getRateLimitHeaders } = await loadRateLimit()
    const resetAt = new Date(NOW)

    expect(getRateLimitHeaders({ allowed: true, remaining: 4, resetAt })).not.toHaveProperty('Retry-After')
    expect(getRateLimitHeaders({ allowed: false, remaining: 0, resetAt, retryAfter: 30 })).toMatchObject({
      'X-RateLimit-Remaining': '0',
      'X-RateLimit-Reset': '2026-01-01T00:00:00.000Z',
      'Retry-After': '30',
    })
  })

  it('getApiRateLimitId separates buckets', async () => {
    const { getApiRateLimitId } = await loadRateLimit()
    expect(getApiRateLimitId('203.0.113.1')).toBe('api:default:203.0.113.1')
    expect(getApiRateLimitId('203.0.113.1', 'export')).toBe('api:export:203.0.113.1')
  })
})

describe('shouldTrustProxyHeaders', () => {
  const proxied = { 'x-forwarded-for': '198.51.100.10', 'x-forwarded-proto': 'https' }

  it.each([
    { address: '127.0.0.1', trusted: true },
    { address: '::1', trusted: true },
    { address: '10.1.2.3', trusted: true },
    { address: '192.168.1.5', trusted: true },
    { address: '172.16.0.1', trusted: true },
    { address: '172.31.255.1', trusted: true },
    { address: '172.15.0.1', trusted: false },
    { address: '172.32.0.1', trusted: false },
    { address: 'FC00::1', trusted: true },
    { address: 'fd12::1', trusted: true },
    { address: 'fe80::1', trusted: true },
    { address: '2001:db8::1', trusted: false },
    { address: '203.0.113.10', trusted: false },
    { address: 'proxy.internal', trusted: false },
    { address: undefined, trusted: false },
  ])('auto mode with a direct peer $address -> $trusted', async ({ address, trusted }) => {
    const { shouldTrustProxyHeaders } = await loadRateLimit({ NODE_ENV: 'production' })
    expect(shouldTrustProxyHeaders({ headers: proxied, socket: { remoteAddress: address } })).toBe(trusted)
    expect(shouldTrustProxyHeaders({ headers: proxied, ip: address })).toBe(trusted)
  })

  it.each<{ name: string; env?: Record<string, string>; headers?: Record<string, string>; trusted: boolean }>([
    { name: 'no headers at all', trusted: false },
    { name: 'a forwarded chain without proxy metadata', headers: { 'x-forwarded-for': '198.51.100.10' }, trusted: false },
    { name: 'proxy metadata without a forwarded chain', headers: { via: '1.1 proxy' }, trusted: false },
    { name: 'x-forwarded-host metadata', headers: { 'x-forwarded-for': '198.51.100.10', 'x-forwarded-host': 'crm.example.com' }, trusted: true },
    { name: 'via metadata', headers: { 'x-forwarded-for': '198.51.100.10', via: '1.1 proxy' }, trusted: true },
    { name: 'x-real-ip that is not enabled', headers: { 'x-real-ip': '198.51.100.10', via: '1.1 proxy' }, trusted: false },
    {
      name: 'x-real-ip that is enabled',
      env: { TRUST_X_REAL_IP: ' TRUE ' },
      headers: { 'x-real-ip': '198.51.100.10', via: '1.1 proxy' },
      trusted: true,
    },
    { name: 'an explicit opt-out', env: { TRUST_PROXY_HEADERS: 'false' }, headers: proxied, trusted: false },
  ])('auto mode behind a private proxy with $name -> $trusted', async ({ env, headers, trusted }) => {
    const { shouldTrustProxyHeaders } = await loadRateLimit({ NODE_ENV: 'production', ...env })
    expect(shouldTrustProxyHeaders({ headers, socket: { remoteAddress: '10.0.0.1' } })).toBe(trusted)
  })
})

describe('getIP', () => {
  it.each([
    { name: 'IPv4 with a port', header: '198.51.100.10:4431', expected: '198.51.100.10' },
    { name: 'bracketed IPv6', header: '[2001:db8::1]', expected: '2001:db8::1' },
    { name: 'bracketed IPv6 with a port', header: '[2001:db8::1]:443', expected: '2001:db8::1' },
    { name: 'an obfuscated value', header: 'unknown', expected: '10.0.0.1' },
    { name: 'a bracketed host name', header: '[localhost]:80', expected: '10.0.0.1' },
    { name: 'an out-of-range IPv4 with a port', header: '999.1.1.1:80', expected: '10.0.0.1' },
    { name: 'only separators', header: ' , ,', expected: '10.0.0.1' },
  ])('normalizes $name in X-Forwarded-For', async ({ header, expected }) => {
    const { getIP } = await loadRateLimit({ NODE_ENV: 'production', TRUST_PROXY_HEADERS: 'true' })
    expect(getIP({ headers: { 'x-forwarded-for': header }, socket: { remoteAddress: '10.0.0.1' } })).toBe(expected)
  })

  const chain = Array.from({ length: 12 }, (_, i) => `198.51.100.${i + 1}`).join(', ')

  it.each([
    { hops: undefined, expected: '198.51.100.12' },
    { hops: '0', expected: '198.51.100.12' },
    { hops: '-3', expected: '198.51.100.12' },
    { hops: 'two', expected: '198.51.100.12' },
    { hops: ' 3 ', expected: '198.51.100.10' },
    { hops: '500', expected: '198.51.100.3' },
  ])('takes the client from the right of the chain with TRUSTED_PROXY_HOPS=$hops', async ({ hops, expected }) => {
    const { getIP } = await loadRateLimit({ TRUST_PROXY_HEADERS: 'true', TRUSTED_PROXY_HOPS: hops })
    expect(getIP({ headers: { 'x-forwarded-for': chain } })).toBe(expected)
  })

  it('uses the farthest known address when the chain is shorter than the hop count', async () => {
    const { getIP } = await loadRateLimit({ TRUST_PROXY_HEADERS: 'true', TRUSTED_PROXY_HOPS: '5' })
    expect(getIP({ headers: { 'x-forwarded-for': '198.51.100.1, 198.51.100.2' } })).toBe('198.51.100.1')
  })

  it.each<{ name: string; headers: Headers | Record<string, string | string[]>; expected: string }>([
    { name: 'a Headers object', headers: new Headers({ 'X-Forwarded-For': '198.51.100.7' }), expected: '198.51.100.7' },
    { name: 'an upper-case map key', headers: { 'X-FORWARDED-FOR': '198.51.100.7' }, expected: '198.51.100.7' },
    { name: 'a repeated header', headers: { 'x-forwarded-for': ['198.51.100.7', '198.51.100.8'] }, expected: '198.51.100.7' },
    { name: 'an empty repeated header', headers: { 'x-forwarded-for': [] }, expected: 'local-dev' },
  ])('reads $name', async ({ headers, expected }) => {
    const { getIP } = await loadRateLimit({ TRUST_PROXY_HEADERS: 'true' })
    expect(getIP({ headers })).toBe(expected)
  })

  it('falls back from invalid Cloudflare and X-Real-IP values to the next source', async () => {
    const { getIP } = await loadRateLimit({ TRUST_PROXY_HEADERS: 'true', TRUST_CLOUDFLARE: 'true', TRUST_X_REAL_IP: 'true' })
    const headers = { 'cf-connecting-ip': 'spoofed', 'x-real-ip': 'spoofed' }

    expect(getIP({ headers: { ...headers, 'x-forwarded-for': '198.51.100.10' } })).toBe('198.51.100.10')
    expect(getIP({ headers, ip: ' 203.0.113.5 ' })).toBe('203.0.113.5')
  })

  it.each([
    { nodeEnv: 'development', expected: 'local-dev' },
    { nodeEnv: 'production', expected: 'unknown' },
  ])('returns $expected without any address in $nodeEnv', async ({ nodeEnv, expected }) => {
    const { getIP } = await loadRateLimit({ NODE_ENV: nodeEnv })
    expect(getIP({ ip: '   ', socket: { remoteAddress: 'not-an-ip' } })).toBe(expected)
  })
})
