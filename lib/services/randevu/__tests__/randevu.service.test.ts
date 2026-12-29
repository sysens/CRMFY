import 'reflect-metadata'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('sharp', () => ({ default: vi.fn() }))
vi.mock('undici', () => ({ request: vi.fn() }))
vi.mock('@/lib/server/redis', () => ({ redis: {} }))
vi.mock('@sentry/nextjs', () => ({
  addBreadcrumb: vi.fn(),
  captureException: vi.fn(),
}))
vi.mock('@/lib/server/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

import { RandevuService, type RandevuCheckData } from '../randevu.service'
import { isCaptchaSolverEnabled, type CaptchaService } from '../captcha.service'
import type { SessionService } from '../session.service'
import type { RandevuCacheService } from '../cache.service'
import { RANDEVU_MESSAGES } from '../constants'

function buildService() {
  const sessionService = {
    createSession: vi.fn(async () => ({ cookies: {}, csrfToken: '', captchaDeText: '', captchaSrc: '/c', createdAt: Date.now() })),
    isSessionValid: vi.fn(() => true),
    login: vi.fn(async () => ({ donusDegerleri: { devamEdebilir: true } })),
    getStatus: vi.fn(async () => ({ status: 'OK' })),
  }
  const captchaService = { solveCaptcha: vi.fn(async () => 'ABCDEFGH') }
  const cacheService = {
    getResult: vi.fn(async () => null),
    cacheResult: vi.fn(async () => undefined),
    getSession: vi.fn(async () => null),
    cacheSession: vi.fn(async () => undefined),
    deleteSession: vi.fn(async () => undefined),
  }
  const service = new RandevuService(
    sessionService as unknown as SessionService,
    captchaService as unknown as CaptchaService,
    cacheService as unknown as RandevuCacheService
  )
  return { service, sessionService, captchaService, cacheService }
}

const DATA: RandevuCheckData = {
  basvuruNo: '2026-11-0000001',
  pasaportBelgeNo: 'AB1234567',
  eposta: 'person@example.com',
}

describe('RandevuService security', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('keeps the third-party captcha solver disabled unless explicitly enabled', async () => {
    vi.stubEnv('RANDEVU_CAPTCHA_SOLVER_ENABLED', '')
    expect(isCaptchaSolverEnabled()).toBe(false)

    const { service, captchaService, sessionService } = buildService()
    const result = await service.checkStatus(DATA, 'user-1')

    expect(result.success).toBe(false)
    expect(result.error).toBe(RANDEVU_MESSAGES.CAPTCHA_SOLVER_DISABLED)
    expect(captchaService.solveCaptcha).not.toHaveBeenCalled()
    expect(sessionService.createSession).not.toHaveBeenCalled()
  })

  it('never passes applicant data to the captcha solver', async () => {
    vi.stubEnv('RANDEVU_CAPTCHA_SOLVER_ENABLED', 'true')

    const { service, captchaService } = buildService()
    await service.checkStatus(DATA, 'user-1')

    expect(captchaService.solveCaptcha).toHaveBeenCalledTimes(1)
    const serializedArgs = JSON.stringify(captchaService.solveCaptcha.mock.calls)
    expect(serializedArgs).not.toContain(DATA.pasaportBelgeNo)
    expect(serializedArgs).not.toContain(DATA.basvuruNo)
  })

  it('binds the result cache to the document number, not only the application number', async () => {
    vi.stubEnv('RANDEVU_CAPTCHA_SOLVER_ENABLED', 'true')

    const { service, cacheService } = buildService()
    await service.checkStatus(DATA, 'user-1')
    await service.checkStatus({ ...DATA, pasaportBelgeNo: 'ZZ0000000' }, 'user-2')

    const [firstKey, secondKey] = cacheService.getResult.mock.calls.map((call) => (call as unknown[])[0])
    expect(firstKey).not.toBe(secondKey)
    expect(String(firstKey)).not.toContain(DATA.basvuruNo)
    expect(String(firstKey)).not.toContain(DATA.pasaportBelgeNo)
  })
})
