import { createHmac } from 'node:crypto'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { nonceStore, redisEval } = vi.hoisted(() => ({
  nonceStore: new Map<string, string>(),
  redisEval: vi.fn<(script: string, keys: string[], args: string[]) => Promise<unknown>>(async () => {
    throw new Error('redis unavailable')
  }),
}))

vi.mock('@/lib/server/redis', () => ({
  setWithCache: vi.fn(async (key: string, value: unknown) => {
    nonceStore.set(key, String(value))
  }),
  getWithCache: vi.fn(async (key: string) => {
    const value = nonceStore.get(key)
    return value ?? null
  }),
  deleteWithCache: vi.fn(async (key: string) => {
    nonceStore.delete(key)
  }),
  invalidateLocalCacheKey: vi.fn((key: string) => {
    nonceStore.delete(key)
  }),
  redis: {
    eval: redisEval,
  },
}))

import { setWithCache } from '@/lib/server/redis'

import {
  createWebformSubmissionCookieValue,
  createWebformSubmissionToken,
  getWebformSubmissionCookieName,
  validateWebformSubmissionToken,
} from '../submission-token'

describe('webform submission token', () => {
  beforeEach(() => {
    nonceStore.clear()
    process.env.WEBFORM_SUBMISSION_SECRET = 'test-webform-submission-secret'
    redisEval.mockClear()
  })

  it('accepts a fresh token only once', async () => {
    const cookieValue = createWebformSubmissionCookieValue()
    const token = await createWebformSubmissionToken({
      webformId: 'wf_1',
      origin: 'http://localhost:3000',
      userAgent: 'vitest-agent',
      cookieValue,
      ipAddress: '127.0.0.1',
      now: 1_700_000_000_000,
    })

    await expect(
      validateWebformSubmissionToken({
        token,
        webformId: 'wf_1',
        origin: 'http://localhost:3000',
        userAgent: 'vitest-agent',
        cookieValue,
        ipAddress: '127.0.0.1',
        now: 1_700_000_001_300,
      })
    ).resolves.toBe(true)

    await expect(
      validateWebformSubmissionToken({
        token,
        webformId: 'wf_1',
        origin: 'http://localhost:3000',
        userAgent: 'vitest-agent',
        cookieValue,
        ipAddress: '127.0.0.1',
        now: 1_700_000_001_400,
      })
    ).resolves.toBe(false)
  })

  it('rejects token reuse with a different cookie value', async () => {
    const token = await createWebformSubmissionToken({
      webformId: 'wf_2',
      origin: 'http://localhost:3000',
      userAgent: 'vitest-agent',
      cookieValue: 'original-cookie',
      ipAddress: '127.0.0.1',
      now: 1_700_000_000_000,
    })

    await expect(
      validateWebformSubmissionToken({
        token,
        webformId: 'wf_2',
        origin: 'http://localhost:3000',
        userAgent: 'vitest-agent',
        cookieValue: 'different-cookie',
        ipAddress: '127.0.0.1',
        now: 1_700_000_001_300,
      })
    ).resolves.toBe(false)
  })

  it('rejects token reuse from a different IP address', async () => {
    const token = await createWebformSubmissionToken({
      webformId: 'wf_3',
      origin: 'http://localhost:3000',
      userAgent: 'vitest-agent',
      cookieValue: 'cookie-value',
      ipAddress: '127.0.0.1',
      now: 1_700_000_000_000,
    })

    await expect(
      validateWebformSubmissionToken({
        token,
        webformId: 'wf_3',
        origin: 'http://localhost:3000',
        userAgent: 'vitest-agent',
        cookieValue: 'cookie-value',
        ipAddress: '127.0.0.2',
        now: 1_700_000_001_300,
      })
    ).resolves.toBe(false)
  })

  it('rejects token submitted too quickly', async () => {
    const token = await createWebformSubmissionToken({
      webformId: 'wf_4',
      origin: 'http://localhost:3000',
      userAgent: 'vitest-agent',
      cookieValue: 'cookie-value',
      ipAddress: '127.0.0.1',
      now: 1_700_000_000_000,
    })

    await expect(
      validateWebformSubmissionToken({
        token,
        webformId: 'wf_4',
        origin: 'http://localhost:3000',
        userAgent: 'vitest-agent',
        cookieValue: 'cookie-value',
        ipAddress: '127.0.0.1',
        now: 1_700_000_000_500,
        minAgeMs: 1_000,
      })
    ).resolves.toBe(false)
  })

  const NOW = 1_700_000_000_000
  const visitor = {
    webformId: 'wf_1',
    origin: 'http://localhost:3000',
    userAgent: 'vitest-agent',
    cookieValue: 'cookie-value',
    ipAddress: '127.0.0.1',
  }
  const issue = (overrides: Partial<Parameters<typeof createWebformSubmissionToken>[0]> = {}) =>
    createWebformSubmissionToken({ ...visitor, now: NOW, ...overrides })
  const validate = (token: string, overrides: Partial<Parameters<typeof validateWebformSubmissionToken>[0]> = {}) =>
    validateWebformSubmissionToken({ ...visitor, token, now: NOW + 1_000, ...overrides })

  /** Imzosi to'g'ri, ichi esa ixtiyoriy token */
  function signRaw(content: string): string {
    const encoded = Buffer.from(content, 'utf8').toString('base64url')
    const signature = createHmac('sha256', 'test-webform-submission-secret').update(encoded).digest('base64url')
    return `${encoded}.${signature}`
  }

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
  })

  it.each([
    [1, true],
    ['1', true],
    [0, false],
    [null, false],
  ])('trusts the atomic Redis answer %j', async (answer, expected) => {
    const token = await issue()
    const [key, nonce] = [...nonceStore.entries()][0] ?? []
    redisEval.mockResolvedValueOnce(answer)

    await expect(validate(token)).resolves.toBe(expected)
    expect(redisEval).toHaveBeenCalledWith(expect.stringContaining('DEL'), [key], [nonce])
    // Lokal keshdagi nusxa qolsa, token ikkinchi marta o'tib ketadi
    expect(nonceStore.has(key ?? '')).toBe(false)
  })

  it.each(['', 'payload', '.signature', 'payload.', 'a.b.c'])('rejects the malformed token %j', async (token) => {
    await expect(validate(token)).resolves.toBe(false)
    expect(redisEval).not.toHaveBeenCalled()
  })

  it('rejects a changed payload and a changed signature', async () => {
    const token = await issue()
    const [payload = '', signature = ''] = token.split('.')
    const forged = Buffer.from(
      JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')), webformId: 'wf_2' })
    ).toString('base64url')
    const flipped = `${signature.startsWith('A') ? 'B' : 'A'}${signature.slice(1)}`

    await expect(validate(`${forged}.${signature}`, { webformId: 'wf_2' })).resolves.toBe(false)
    await expect(validate(`${payload}.${flipped}`)).resolves.toBe(false)
    await expect(validate(`${payload}.${signature.slice(1)}`)).resolves.toBe(false)
    await expect(validate(token)).resolves.toBe(true)
  })

  it('rejects a token signed with another secret', async () => {
    const token = await issue()
    vi.stubEnv('WEBFORM_SUBMISSION_SECRET', 'another-test-secret')

    await expect(validate(token)).resolves.toBe(false)
  })

  const completePayload = {
    webformId: 'wf_1',
    origin: 'http://localhost:3000',
    userAgentHash: 'a',
    cookieHash: 'b',
    ipHash: 'c',
    nonce: 'd',
    issuedAt: NOW,
    expiresAt: NOW + 60_000,
  }

  it.each(Object.keys(completePayload))('rejects a signed payload without %s', async (field) => {
    await expect(validate(signRaw(JSON.stringify({ ...completePayload, [field]: undefined })))).resolves.toBe(false)
    expect(redisEval).not.toHaveBeenCalled()
  })

  it.each(['not json', 'null'])('rejects the signed content %j', async (content) => {
    await expect(validate(signRaw(content))).resolves.toBe(false)
  })

  it.each([
    [899_999, true],
    [900_000, true],
    [900_001, false],
  ])('is valid for 15 minutes (%i ms later: %s)', async (age, expected) => {
    const token = await issue()

    await expect(validate(token, { now: NOW + age })).resolves.toBe(expected)
  })

  it('measures the age with the system clock by default', async () => {
    vi.useFakeTimers({ now: NOW })
    const expired = await issue({ now: undefined })
    vi.setSystemTime(NOW + 1)
    const fresh = await issue({ now: undefined })

    vi.setSystemTime(NOW + 900_001)
    await expect(validate(expired, { now: undefined })).resolves.toBe(false)
    await expect(validate(fresh, { now: undefined })).resolves.toBe(true)
  })

  it.each([
    ['form', { webformId: 'wf_2' }],
    ['origin', { origin: 'https://evil.example' }],
    ['browser', { userAgent: 'other-agent' }],
    ['unknown browser', { userAgent: null }],
  ])('rejects a token from another %s without spending it', async (_label, overrides) => {
    const token = await issue()

    await expect(validate(token, overrides)).resolves.toBe(false)
    await expect(validate(token)).resolves.toBe(true)
  })

  it('works for a visitor without a user agent', async () => {
    const token = await issue({ userAgent: null })

    await expect(validate(token, { userAgent: null })).resolves.toBe(true)
  })

  it('reads the minimum age from the environment', async () => {
    vi.stubEnv('WEBFORM_SUBMISSION_MIN_AGE_MS', '2000')
    const token = await issue()

    await expect(validate(token, { now: NOW + 1_999 })).resolves.toBe(false)
    await expect(validate(token, { now: NOW + 2_000 })).resolves.toBe(true)
  })

  it.each([
    [undefined, 900],
    [1_500, 2],
    [10, 1],
  ])('keeps the nonce as long as the token (ttlMs=%s)', async (ttlMs, seconds) => {
    await issue({ ttlMs })

    expect(vi.mocked(setWithCache).mock.lastCall?.[2]).toEqual({ ex: seconds, localTtl: ttlMs ?? 900_000 })
  })

  it('falls back to SESSION_SECRET but never works with a short or missing secret', async () => {
    vi.stubEnv('WEBFORM_SUBMISSION_SECRET', '')
    vi.stubEnv('SESSION_SECRET', 'test-session-secret-key')
    const token = await issue()
    await expect(validate(token)).resolves.toBe(true)

    const message = 'WEBFORM_SUBMISSION_SECRET or SESSION_SECRET must be configured'
    vi.stubEnv('SESSION_SECRET', '')
    await expect(issue()).rejects.toThrow(message)
    vi.stubEnv('SESSION_SECRET', `short${' '.repeat(20)}`)
    await expect(validate(token)).rejects.toThrow(message)
  })

  it('builds a cookie name that is safe for any form id', () => {
    expect(getWebformSubmissionCookieName('wf-1_A')).toBe('wf_submit_wf-1_A')
    expect(getWebformSubmissionCookieName('wf 1;=/')).toBe('wf_submit_wf_1___')
  })
})
