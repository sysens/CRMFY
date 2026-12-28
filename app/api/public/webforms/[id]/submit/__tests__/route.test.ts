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
  transactionMock,
  customFieldDefinitionFindMany,
  findContactByIdentifiersMock,
  upsertCustomFieldValuesMock,
  ensureLeadSourceMock,
  tx,
} = vi.hoisted(() => ({
  findFirst: vi.fn(),
  legacyRateLimit: vi.fn(),
  validateToken: vi.fn(),
  getTurnstileConfigErrorMock: vi.fn(() => null),
  verifyTurnstileTokenMock: vi.fn<() => Promise<TurnstileMockResult>>(async () => ({ success: true })),
  enqueueWebformSideEffectsOutboxMock: vi.fn(),
  transactionMock: vi.fn(),
  customFieldDefinitionFindMany: vi.fn(),
  findContactByIdentifiersMock: vi.fn(),
  upsertCustomFieldValuesMock: vi.fn(),
  ensureLeadSourceMock: vi.fn(),
  tx: {
    contact: { create: vi.fn(), update: vi.fn() },
    workspaceMember: { findFirst: vi.fn() },
    lead: { create: vi.fn() },
    deal: { create: vi.fn() },
    webformSubmission: { create: vi.fn() },
    timelineEvent: { create: vi.fn() },
  },
}))

vi.mock('@/lib/server/app-url', () => ({
  getAppUrlBase: vi.fn(() => 'http://localhost:3000'),
}))

vi.mock('@/lib/server/db', () => ({
  prisma: {
    $transaction: transactionMock,
    customFieldDefinition: {
      findMany: customFieldDefinitionFindMany,
    },
    webform: {
      findFirst,
    },
  },
}))

vi.mock('@/lib/server/custom-fields', () => ({
  upsertCustomFieldValues: upsertCustomFieldValuesMock,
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
  ensureLeadSource: ensureLeadSourceMock,
}))

vi.mock('@/lib/server/contacts', () => ({
  findContactByIdentifiers: findContactByIdentifiersMock,
  normalizeEmail: vi.fn((value: string | null) => value),
  normalizePhone: vi.fn((value: string | null) => value),
}))

vi.mock('@/lib/server/realtime', () => ({
  broadcastRealtime: vi.fn(),
}))

vi.mock('@/lib/server/outbox-events', () => ({
  enqueueWebformSideEffectsOutbox: enqueueWebformSideEffectsOutboxMock,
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

describe('POST /api/public/webforms/[id]/submit persistence', () => {
  const trustedHeaders = {
    origin: 'http://localhost:3000',
    referer: 'http://localhost:3000/webforms/wf_1',
    'content-type': 'application/json',
    'sec-fetch-site': 'same-origin',
    'sec-fetch-mode': 'cors',
    'x-webform-submit-token': 'token',
    cookie: 'wf_submit_wf_1=cookie-value',
  }

  function submitRequest(body: Record<string, unknown>) {
    return new NextRequest('http://localhost:3000/api/public/webforms/wf_1/submit', {
      method: 'POST',
      headers: trustedHeaders,
      body: JSON.stringify({ turnstileToken: 'ok', ...body }),
    })
  }

  beforeEach(() => {
    vi.clearAllMocks()
    legacyRateLimit.mockResolvedValue({ isAllowed: true, remaining: 4, reset: 600 })
    validateToken.mockResolvedValue(true)
    getTurnstileConfigErrorMock.mockReturnValue(null)
    verifyTurnstileTokenMock.mockResolvedValue({ success: true })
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
      fieldsJson: [
        { key: 'name', label: 'Name', type: 'text', required: true },
        { key: 'phone', label: 'Phone', type: 'phone', required: false },
        { key: 'shahar', label: 'Shahar', type: 'text', required: false },
      ],
    })
    ensureLeadSourceMock.mockResolvedValue({ id: 'ls_webform' })
    findContactByIdentifiersMock.mockResolvedValue(null)
    customFieldDefinitionFindMany.mockResolvedValue([])
    upsertCustomFieldValuesMock.mockResolvedValue(undefined)
    tx.contact.create.mockResolvedValue({ id: 'contact_new' })
    tx.contact.update.mockResolvedValue({ id: 'contact_existing' })
    tx.workspaceMember.findFirst.mockResolvedValue(null)
    tx.lead.create.mockResolvedValue({ id: 'lead_1' })
    tx.deal.create.mockResolvedValue({ id: 'deal_1' })
    tx.webformSubmission.create.mockResolvedValue({ id: 'sub_1' })
    tx.timelineEvent.create.mockResolvedValue({ id: 'tl_1' })
    transactionMock.mockImplementation(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx))
  })

  it('never overwrites an existing contact email matched by phone', async () => {
    findContactByIdentifiersMock.mockResolvedValue({
      id: 'contact_existing',
      name: 'Haqiqiy mijoz',
      email: 'owner@example.com',
      phone: '+998901234567',
      leadSourceId: 'ls_other',
    })

    const response = await POST(
      submitRequest({ name: 'Attacker', phone: '+998901234567', email: 'attacker@example.com' }),
      { params: Promise.resolve({ id: 'wf_1' }) }
    )

    expect(response.status).toBe(200)
    expect(tx.contact.update).not.toHaveBeenCalled()
    expect(tx.contact.create).not.toHaveBeenCalled()
    expect(tx.lead.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ contactId: 'contact_existing', email: 'attacker@example.com' }),
      })
    )
  })

  it('fills only empty non-identifier fields of an existing contact', async () => {
    findContactByIdentifiersMock.mockResolvedValue({
      id: 'contact_existing',
      name: '',
      email: null,
      phone: '+998901234567',
      leadSourceId: null,
    })

    await POST(
      submitRequest({ name: 'Ali', phone: '+998901234567', email: 'new@example.com' }),
      { params: Promise.resolve({ id: 'wf_1' }) }
    )

    expect(tx.contact.update).toHaveBeenCalledTimes(1)
    const updateArgs = tx.contact.update.mock.calls[0]?.[0] as { data: Record<string, unknown> }
    expect(updateArgs.data).toEqual({ name: 'Ali', leadSourceId: 'ls_webform' })
    expect(updateArgs.data).not.toHaveProperty('email')
    expect(updateArgs.data).not.toHaveProperty('phone')
  })

  it('ignores custom field keys that are not configured on the form', async () => {
    customFieldDefinitionFindMany.mockResolvedValue([{ id: 'cf_city', key: 'shahar' }])

    const response = await POST(
      submitRequest({ name: 'Ali', shahar: 'Toshkent', vip_status: 'gold', ownerScore: 999 }),
      { params: Promise.resolve({ id: 'wf_1' }) }
    )

    expect(response.status).toBe(200)
    expect(customFieldDefinitionFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ key: { in: ['shahar'] } }),
      })
    )
    expect(upsertCustomFieldValuesMock).toHaveBeenCalledWith({
      workspaceId: 'ws_1',
      entityType: 'lead',
      entityId: 'lead_1',
      values: [{ fieldId: 'cf_city', value: 'Toshkent' }],
    })
  })

  it('keeps the lead when the post-commit custom field write fails', async () => {
    customFieldDefinitionFindMany.mockResolvedValue([{ id: 'cf_city', key: 'shahar' }])
    upsertCustomFieldValuesMock.mockRejectedValue(new Error('numeric field overflow'))

    const response = await POST(
      submitRequest({ name: 'Ali', shahar: 'Toshkent' }),
      { params: Promise.resolve({ id: 'wf_1' }) }
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ success: true, leadId: 'lead_1' })
  })

  it('retries in a fresh transaction after a unique constraint race', async () => {
    transactionMock
      .mockRejectedValueOnce(Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }))
      .mockImplementationOnce(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx))

    const response = await POST(
      submitRequest({ name: 'Ali', phone: '+998901234567' }),
      { params: Promise.resolve({ id: 'wf_1' }) }
    )

    expect(response.status).toBe(200)
    expect(transactionMock).toHaveBeenCalledTimes(2)
  })
})
