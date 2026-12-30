import 'reflect-metadata'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const redisGet = vi.hoisted(() => vi.fn())

vi.mock('sharp', () => ({ default: vi.fn() }))
vi.mock('undici', () => ({ request: vi.fn() }))
vi.mock('@/lib/server/redis', () => ({ redis: { get: redisGet } }))
vi.mock('@sentry/nextjs', () => ({
  addBreadcrumb: vi.fn(),
  captureException: vi.fn(),
}))
vi.mock('@/lib/server/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

import sharp from 'sharp'
import { request } from 'undici'

import { RandevuService, formatRandevuPhone, type RandevuCheckData } from '../randevu.service'
import { CaptchaService, isCaptchaSolverEnabled } from '../captcha.service'
import { SessionService } from '../session.service'
import { RandevuCacheService } from '../cache.service'
import { RANDEVU_CONFIG, RANDEVU_MESSAGES } from '../constants'

function buildService() {
  const sessionService = {
    createSession: vi.fn(async () => ({ cookies: {}, csrfToken: '', captchaDeText: '', captchaSrc: '/c' })),
    login: vi.fn(async () => ({ donusDegerleri: { devamEdebilir: true } })),
    getStatus: vi.fn(async () => ({ status: 'OK' })),
  }
  const captchaService = { solveCaptcha: vi.fn(async () => 'ABCDEFGH') }
  const cacheService = {
    getResult: vi.fn(async () => null),
    cacheResult: vi.fn(async () => undefined),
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
    const result = await service.checkStatus(DATA)

    expect(result.success).toBe(false)
    expect(result.error).toBe(RANDEVU_MESSAGES.CAPTCHA_SOLVER_DISABLED)
    expect(captchaService.solveCaptcha).not.toHaveBeenCalled()
    expect(sessionService.createSession).not.toHaveBeenCalled()
  })

  it('never passes applicant data to the captcha solver', async () => {
    vi.stubEnv('RANDEVU_CAPTCHA_SOLVER_ENABLED', 'true')

    const { service, captchaService } = buildService()
    await service.checkStatus(DATA)

    expect(captchaService.solveCaptcha).toHaveBeenCalledTimes(1)
    const serializedArgs = JSON.stringify(captchaService.solveCaptcha.mock.calls)
    expect(serializedArgs).not.toContain(DATA.pasaportBelgeNo)
    expect(serializedArgs).not.toContain(DATA.basvuruNo)
  })

  it('binds the result cache to the document number, not only the application number', async () => {
    vi.stubEnv('RANDEVU_CAPTCHA_SOLVER_ENABLED', 'true')

    const { service, cacheService } = buildService()
    await service.checkStatus(DATA)
    await service.checkStatus({ ...DATA, pasaportBelgeNo: 'ZZ0000000' })

    const [firstKey, secondKey] = cacheService.getResult.mock.calls.map((call) => (call as unknown[])[0])
    expect(firstKey).not.toBe(secondKey)
    expect(String(firstKey)).not.toContain(DATA.basvuruNo)
    expect(String(firstKey)).not.toContain(DATA.pasaportBelgeNo)
  })
})

describe('Randevu result cache, site errors and phone format', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns the cached result that the Redis adapter already parsed', async () => {
    redisGet.mockResolvedValueOnce({ success: true, status: 'Onaylandı' })

    expect(await new RandevuCacheService().getResult('hash', 'email')).toEqual({ success: true, status: 'Onaylandı' })
  })

  it.each([
    [503, '<html><img id="CaptchaImage" src="/c"></html>'],
    [200, '<html>Bakım çalışması</html>'],
  ])('reports the site as unavailable for status %i without a usable captcha page', async (statusCode, html) => {
    vi.mocked(request).mockResolvedValueOnce({
      statusCode,
      headers: {},
      body: { text: async () => html },
    } as unknown as Awaited<ReturnType<typeof request>>)

    await expect(new SessionService().createSession(new AbortController().signal)).rejects.toThrow(RANDEVU_MESSAGES.SITE_UNAVAILABLE)
  })

  it('reports the site as unavailable when the connection fails', async () => {
    vi.mocked(request).mockRejectedValueOnce(new Error('connect ECONNREFUSED'))

    await expect(new SessionService().createSession(new AbortController().signal)).rejects.toThrow(RANDEVU_MESSAGES.SITE_UNAVAILABLE)
  })

  it.each([
    ['+905551234567', '(555) 123-45-67'],
    ['05551234567', '(555) 123-45-67'],
    ['5551234567', '(555) 123-45-67'],
    ['+998901234567', null],
  ])('formats %s for the e-ikamet form', (phone, expected) => {
    expect(formatRandevuPhone(phone)).toBe(expected)
  })
})

describe('Randevu check time limit', () => {
  type SiteResponse = Awaited<ReturnType<typeof request>>
  type RequestOptions = { signal: AbortSignal }

  const page = (statusCode: number, body: string) =>
    ({ statusCode, headers: {}, body: { text: async () => body } }) as unknown as SiteResponse
  // Undici rejects a waiting request with the reason of its signal
  const silence = (_url: unknown, options: unknown) =>
    new Promise<never>((_, reject) => {
      const { signal } = options as RequestOptions
      signal.addEventListener('abort', () => reject(signal.reason))
    })
  const checkWithRealSession = () => {
    const { captchaService, cacheService } = buildService()
    return new RandevuService(
      new SessionService(),
      captchaService as unknown as CaptchaService,
      cacheService as unknown as RandevuCacheService
    ).checkStatus(DATA)
  }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    vi.stubEnv('RANDEVU_CAPTCHA_SOLVER_ENABLED', 'true')
    // Fake timers do not reach the native AbortSignal.timeout
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const controller = new AbortController()
      setTimeout(() => controller.abort(new DOMException('timed out', 'TimeoutError')), ms)
      return controller.signal
    })
  })

  afterEach(() => {
    vi.mocked(request).mockReset()
    vi.useRealTimers()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  const loginPage = page(200, '<img id="CaptchaImage" src="/c">')
  const loggedIn = page(200, '{"donusDegerleri":{"devamEdebilir":true}}')

  it.each([
    { step: 'the login page', answers: [] },
    { step: 'the login', answers: [loginPage] },
    { step: 'the options page', answers: [loginPage, loggedIn] },
    { step: 'the status page', answers: [loginPage, loggedIn, page(200, '<a href="?basvuruKayitNo=1">')] },
  ])('stops the whole check in time when the site is silent on $step', async ({ answers }) => {
    for (const answer of answers) vi.mocked(request).mockResolvedValueOnce(answer)
    vi.mocked(request).mockImplementation(silence)
    const startedAt = Date.now()

    const pending = checkWithRealSession()
    await vi.advanceTimersByTimeAsync(RANDEVU_CONFIG.CHECK_TIMEOUT_MS)

    expect(await pending).toEqual({ success: false, error: RANDEVU_MESSAGES.SITE_UNAVAILABLE, attempts: 1 })
    expect(Date.now() - startedAt).toBeLessThanOrEqual(45_000)
    expect(request).toHaveBeenCalledTimes(answers.length + 1)
  })

  it('still tries five times when the site quickly answers with an error', async () => {
    vi.mocked(request).mockResolvedValue(page(503, ''))

    const pending = checkWithRealSession()
    await vi.advanceTimersByTimeAsync(4_000)

    expect(await pending).toEqual({ success: false, error: RANDEVU_MESSAGES.SITE_UNAVAILABLE, attempts: 5 })
  })

  it('applies the same limit to the captcha image and the solver', async () => {
    vi.stubEnv('OPENROUTER_API_KEYS', 'test-key')
    const { signal } = new AbortController()
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({ choices: [{ message: { content: 'ABCDEFGH' } }] })
    )
    vi.stubGlobal('fetch', fetchMock)
    vi.mocked(request).mockResolvedValue({
      body: { arrayBuffer: async () => new ArrayBuffer(1) },
    } as unknown as SiteResponse)
    vi.mocked(sharp).mockReturnValue({
      png: () => ({ toBuffer: async () => Buffer.from('x') }),
    } as unknown as ReturnType<typeof sharp>)
    const session = { cookies: {}, csrfToken: '', captchaDeText: '', captchaSrc: '/c' }

    expect(await new CaptchaService().solveCaptcha(session, signal)).toBe('ABCDEFGH')
    expect((vi.mocked(request).mock.calls[0]?.[1] as RequestOptions).signal).toBe(signal)
    expect(fetchMock.mock.calls[0]?.[1].signal).toBe(signal)
  })
})
