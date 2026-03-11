import { beforeEach, describe, expect, it, vi } from 'vitest'

const { nonceStore, redisEval } = vi.hoisted(() => ({
  nonceStore: new Map<string, string>(),
  redisEval: vi.fn(async (_script: string, _keys: string[], _args: string[]) => {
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

import {
  createWebformSubmissionCookieValue,
  createWebformSubmissionToken,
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
})
