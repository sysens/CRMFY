import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

import { POST } from '../route'

type TurnstileMockResult =
  | { success: true }
  | { success: false; errorCodes: string[] }

const {
  findFirst,
  legacyRateLimit,
  validateToken,
  getTurnstileConfigErrorMock,
  verifyTurnstileTokenMock,
  enqueueWebformSideEffectsOutboxMock,
  scheduleOutboxEventsProcessingMock,
} = vi.hoisted(() => ({
  findFirst: vi.fn(),
  legacyRateLimit: vi.fn(),
  validateToken: vi.fn(),
  getTurnstileConfigErrorMock: vi.fn(() => null),
  verifyTurnstileTokenMock: vi.fn<() => Promise<TurnstileMockResult>>(async () => ({ success: true })),
  enqueueWebformSideEffectsOutboxMock: vi.fn(),
  scheduleOutboxEventsProcessingMock: vi.fn(),
}))

vi.mock('@/lib/server/app-url', () => ({
  getAppUrlBase: vi.fn(() => 'http://localhost:3000'),
}))

vi.mock('@/lib/server/db', () => ({
  prisma: {
    webform: {
      findFirst,
    },
  },
}))

vi.mock('@/lib/server/rate-limit', () => ({
  getIP: vi.fn(() => '127.0.0.1'),
  rateLimit: legacyRateLimit,
}))

vi.mock('@/lib/server/logger', () => ({
  logger: {
    warn: vi.fn(),
    error: vi.fn(),
  },
}))

vi.mock('@/lib/server/lead-sources', () => ({
  ensureLeadSource: vi.fn(),
}))

vi.mock('@/lib/server/contacts', () => ({
  findContactByIdentifiers: vi.fn(),
  normalizeEmail: vi.fn((value: string | null) => value),
  normalizePhone: vi.fn((value: string | null) => value),
}))

vi.mock('@/lib/server/realtime', () => ({
  broadcastRealtime: vi.fn(),
}))

vi.mock('@/lib/server/outbox-events', () => ({
  enqueueWebformSideEffectsOutbox: enqueueWebformSideEffectsOutboxMock,
  scheduleOutboxEventsProcessing: scheduleOutboxEventsProcessingMock,
}))

vi.mock('@/lib/server/scoring', () => ({
  calculateLeadPriority: vi.fn(() => 'medium'),
}))

vi.mock('@/lib/server/lead-stages', () => ({
  normalizeLeadStageId: vi.fn((value: string) => value),
}))

vi.mock('@/lib/server/webforms/submission-token', () => ({
  getWebformSubmissionCookieName: vi.fn((id: string) => `wf_submit_${id}`),
  validateWebformSubmissionToken: validateToken,
}))

vi.mock('@/lib/server/webforms/turnstile', () => ({
  getTurnstileConfigError: getTurnstileConfigErrorMock,
  verifyTurnstileToken: verifyTurnstileTokenMock,
}))

describe('POST /api/public/webforms/[id]/submit', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    legacyRateLimit.mockResolvedValue({
      isAllowed: true,
      remaining: 4,
      reset: 600,
      resetAt: new Date('2026-03-11T12:00:00.000Z'),
    })
    validateToken.mockResolvedValue(true)
    getTurnstileConfigErrorMock.mockReturnValue(null)
    verifyTurnstileTokenMock.mockResolvedValue({ success: true })
  })

  it('rejects requests without the trusted webform referer', async () => {
    const request = new NextRequest('http://localhost:3000/api/public/webforms/wf_1/submit', {
      method: 'POST',
      headers: {
        origin: 'http://localhost:3000',
        'content-type': 'application/json',
        'sec-fetch-site': 'same-origin',
        'sec-fetch-mode': 'cors',
      },
      body: JSON.stringify({ name: 'Test' }),
    })

    const response = await POST(request, { params: Promise.resolve({ id: 'wf_1' }) })

    expect(response.status).toBe(403)
    expect(findFirst).not.toHaveBeenCalled()
    expect(legacyRateLimit).not.toHaveBeenCalled()
  })

  it('rejects requests with invalid fetch metadata', async () => {
    const request = new NextRequest('http://localhost:3000/api/public/webforms/wf_1/submit', {
      method: 'POST',
      headers: {
        origin: 'http://localhost:3000',
        referer: 'http://localhost:3000/webforms/wf_1',
        'content-type': 'application/json',
        'sec-fetch-site': 'cross-site',
        'sec-fetch-mode': 'cors',
      },
      body: JSON.stringify({ name: 'Test' }),
    })

    const response = await POST(request, { params: Promise.resolve({ id: 'wf_1' }) })

    expect(response.status).toBe(403)
    expect(findFirst).not.toHaveBeenCalled()
    expect(legacyRateLimit).not.toHaveBeenCalled()
  })

  it('rejects requests when turnstile verification fails', async () => {
    findFirst.mockResolvedValue({
      id: 'wf_1',
      workspaceId: 'ws_1',
      name: 'Test form',
      enabled: true,
      deletedAt: null,
      pipelineId: 'pipe_1',
      stageId: 'stage_1',
      pipeline: { id: 'pipe_1', name: 'Sales' },
      stage: { id: 'NEW', name: 'Yangi', stageType: 'open' },
      fieldsJson: [{ key: 'name', label: 'Name', type: 'text', required: true }],
    })
    verifyTurnstileTokenMock.mockResolvedValue({
      success: false,
      errorCodes: ['invalid-input-response'],
    })

    const request = new NextRequest('http://localhost:3000/api/public/webforms/wf_1/submit', {
      method: 'POST',
      headers: {
        origin: 'http://localhost:3000',
        referer: 'http://localhost:3000/webforms/wf_1',
        'content-type': 'application/json',
        'sec-fetch-site': 'same-origin',
        'sec-fetch-mode': 'cors',
        'x-webform-submit-token': 'token',
        cookie: 'wf_submit_wf_1=cookie-value',
      },
      body: JSON.stringify({ name: 'Test', turnstileToken: 'bad-token' }),
    })

    const response = await POST(request, { params: Promise.resolve({ id: 'wf_1' }) })

    expect(response.status).toBe(403)
    expect(verifyTurnstileTokenMock).toHaveBeenCalledWith('bad-token', '127.0.0.1', {
      expectedHostname: 'localhost',
      expectedAction: 'webform_submit',
      expectedCdata: 'wf_1',
    })
  })
})
