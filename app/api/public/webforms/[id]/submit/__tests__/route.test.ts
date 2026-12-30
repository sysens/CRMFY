import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

import { getAppUrlBase } from '@/lib/server/app-url'
import { logger } from '@/lib/server/logger'
import { normalizePhoneNumber } from '@/lib/shared/phone'

import { OPTIONS, POST } from '../route'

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
  workspaceFindUnique,
  stageFindFirst,
  tx,
} = vi.hoisted(() => ({
  stageFindFirst: vi.fn(),
  findFirst: vi.fn(),
  legacyRateLimit: vi.fn(),
  validateToken: vi.fn(),
  getTurnstileConfigErrorMock: vi.fn<() => string | null>(() => null),
  verifyTurnstileTokenMock: vi.fn<(token: string, ip: string, options: unknown) => Promise<TurnstileMockResult>>(async () => ({ success: true })),
  enqueueWebformSideEffectsOutboxMock: vi.fn(),
  transactionMock: vi.fn(),
  customFieldDefinitionFindMany: vi.fn(),
  findContactByIdentifiersMock: vi.fn(),
  upsertCustomFieldValuesMock: vi.fn(),
  ensureLeadSourceMock: vi.fn(),
  workspaceFindUnique: vi.fn(),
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
    workspace: { findUnique: workspaceFindUnique },
    stage: { findFirst: stageFindFirst },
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
  getWorkspacePhoneCountry: vi.fn(async () => 'UZ'),
  normalizeEmail: vi.fn((value: string | null) => value),
  normalizePhone: vi.fn((value: string | null, country: string | null) => normalizePhoneNumber(value, { defaultCountry: country })),
}))

vi.mock('@/lib/server/services/analytics/workspace-time-zone', () => ({
  getWorkspaceDefaultCurrency: vi.fn(async () => 'UZS'),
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
  listLeadStages: vi.fn(async () => [
    { id: 'UNASSIGNED', name: 'Saralanmaganlar', isConversion: false },
    { id: 'col_new', name: 'Yangi lid', isConversion: false },
    { id: 'col_vip', name: 'VIP', isConversion: false },
    { id: 'col_won', name: "To'ladi", isConversion: true },
    { id: 'col_lost', name: 'Rad etildi', isConversion: false },
  ]),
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

  it('accepts a trusted submit from a browser that sends no Sec-Fetch headers', async () => {
    const request = submitRequest({ name: 'Ali', phone: '+998901234567' })
    request.headers.delete('sec-fetch-site')
    request.headers.delete('sec-fetch-mode')

    const response = await POST(request, { params: Promise.resolve({ id: 'wf_1' }) })

    expect(response.status).toBe(200)
    expect(tx.lead.create).toHaveBeenCalledTimes(1)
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

  it('keeps an invalid email out of the lead and the contact', async () => {
    await POST(
      submitRequest({ name: 'Ali', phone: '+998901234567', email: 'ali@gmail' }),
      { params: Promise.resolve({ id: 'wf_1' }) }
    )

    expect(tx.lead.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ phone: '+998901234567', email: null }) })
    )
    expect(tx.contact.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ email: null }) })
    )
  })

  it('asks for a full phone number instead of storing "12"', async () => {
    const response = await POST(submitRequest({ name: 'Ali', phone: '12' }), { params: Promise.resolve({ id: 'wf_1' }) })

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'Invalid phone number' })
    expect(tx.lead.create).not.toHaveBeenCalled()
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

  // Lid oynasi maxsus maydon kaliti bilan bir xil bo'lgan javobni forma blokida takrorlamaydi — u saqlanishi shart
  it('stores the message in a lead custom field with the same key', async () => {
    const webform = await findFirst()
    findFirst.mockResolvedValue({ ...webform, fieldsJson: [{ key: 'message', label: 'Xabar', type: 'textarea' }] })
    customFieldDefinitionFindMany.mockResolvedValue([{ id: 'cf_message', key: 'message' }])

    await POST(submitRequest({ message: "Qo'ng'iroq qiling" }), { params: Promise.resolve({ id: 'wf_1' }) })

    expect(upsertCustomFieldValuesMock).toHaveBeenCalledWith(
      expect.objectContaining({ values: [{ fieldId: 'cf_message', value: "Qo'ng'iroq qiling" }] })
    )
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

  describe('form connected to a leads pipeline', () => {
    async function submitTo(
      stage: { id: string; name: string; stageType: string },
      inboxRoutingMode: string,
      pipelineDeletedAt: Date | null = null
    ) {
      const webform = await findFirst()
      findFirst.mockResolvedValue({
        ...webform,
        stage,
        pipeline: { id: 'pipe_1', entityType: 'leads', deletedAt: pipelineDeletedAt },
      })
      workspaceFindUnique.mockResolvedValue({ inboxRoutingMode })
      tx.workspaceMember.findFirst.mockResolvedValue({ userId: 'admin_1' })
      return POST(submitRequest({ name: 'Ali', phone: '90 123 45 67' }), { params: Promise.resolve({ id: 'wf_1' }) })
    }
    const createdLead = () => tx.lead.create.mock.calls[0]?.[0].data

    it('creates only a lead in the chosen column, with the workspace phone country', async () => {
      const response = await submitTo({ id: 'col_vip', name: 'VIP', stageType: 'normal' }, 'per_user')

      expect(await response.json()).toMatchObject({ success: true, leadId: 'lead_1', dealId: null })
      expect(tx.deal.create).not.toHaveBeenCalled()
      expect(createdLead()).toMatchObject({ status: 'col_vip', ownerId: 'admin_1', phone: '+998901234567' })
      expect(findContactByIdentifiersMock).toHaveBeenCalledWith(expect.objectContaining({ defaultCountry: 'UZ' }))
      expect(enqueueWebformSideEffectsOutboxMock).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({ leadId: 'lead_1', leadStatus: 'col_vip', dealId: null })
      )
    })

    it.each([
      ['the default conversion column', { id: 'CONVERTED', name: "Bitimga o'tdi", stageType: 'won' }, null],
      ['a custom conversion column', { id: 'col_won', name: "To'ladi", stageType: 'won' }, null],
      ['a lost column', { id: 'col_lost', name: 'Rad etildi', stageType: 'lost' }, null],
      ['a deleted column', { id: 'col_deleted', name: 'Eski', stageType: 'normal' }, null],
      ['a deleted pipeline', { id: 'col_vip', name: 'VIP', stageType: 'normal' }, new Date()],
    ])('puts the lead into the first column instead of %s', async (_label, stage, pipelineDeletedAt) => {
      await submitTo(stage, 'per_user', pipelineDeletedAt)
      expect(createdLead()).toMatchObject({ status: 'NEW', ownerId: 'admin_1' })

      tx.lead.create.mockClear()
      await submitTo(stage, 'centralized', pipelineDeletedAt)
      expect(createdLead()).toMatchObject({ status: 'UNASSIGNED' })
    })

    it('leaves a first-column lead unassigned for round-robin in centralized mode only', async () => {
      await submitTo({ id: 'col_new', name: 'Yangi lid', stageType: 'normal' }, 'centralized')
      expect(createdLead()).toMatchObject({ status: 'UNASSIGNED' })
      expect(createdLead()).not.toHaveProperty('ownerId')

      tx.lead.create.mockClear()
      await submitTo({ id: 'col_vip', name: 'VIP', stageType: 'normal' }, 'centralized')
      expect(createdLead()).toMatchObject({ status: 'col_vip', ownerId: 'admin_1' })
    })
  })

  it('treats whitespace as empty but accepts 0 and false for required fields', async () => {
    const webform = await findFirst()
    findFirst.mockResolvedValue({
      ...webform,
      fieldsJson: [
        { key: 'name', label: 'Ism', type: 'text', required: true },
        { key: 'bolalar', label: 'Bolalar soni', type: 'text', required: true },
        { key: 'rozilik', label: 'Rozilik', type: 'text', required: true },
      ],
    })
    const context = { params: Promise.resolve({ id: 'wf_1' }) }

    const rejected = await POST(submitRequest({ name: '   ', bolalar: 0, rozilik: false }), context)
    expect(rejected.status).toBe(400)
    expect(await rejected.json()).toEqual({ error: 'Ism is required' })
    expect(tx.lead.create).not.toHaveBeenCalled()

    const accepted = await POST(submitRequest({ name: ' Ali ', bolalar: 0, rozilik: false }), context)
    expect(accepted.status).toBe(200)
    expect(tx.lead.create.mock.calls[0]?.[0].data).toMatchObject({ name: 'Ali' })
    // Lid oynasi maydonlarni formadagi nomi bilan ko'rsatadi
    expect(tx.timelineEvent.create.mock.calls[0]?.[0].data.payloadJson).toMatchObject({
      fieldLabels: { name: 'Ism', bolalar: 'Bolalar soni', rozilik: 'Rozilik' },
    })
  })

  it('saves the lead without the characters the database cannot store', async () => {
    const response = await POST(submitRequest({ name: 'A\u0000li', shahar: '\u0000' }), {
      params: Promise.resolve({ id: 'wf_1' }),
    })

    expect(response.status).toBe(200)
    expect(tx.lead.create.mock.calls[0]?.[0].data.name).toBe('Ali')
    expect(tx.webformSubmission.create.mock.calls[0]?.[0].data.payloadJson).toEqual({ name: 'Ali', shahar: '' })
  })

  it('stores the answers without the one-time captcha token', async () => {
    const response = await POST(submitRequest({ name: 'Ali' }), { params: Promise.resolve({ id: 'wf_1' }) })

    expect(response.status).toBe(200)
    expect(verifyTurnstileTokenMock.mock.calls[0]?.[0]).toBe('ok')
    expect(tx.webformSubmission.create.mock.calls[0]?.[0].data.payloadJson).toEqual({ name: 'Ali' })
    expect(tx.timelineEvent.create.mock.calls[0]?.[0].data.payloadJson.payload).toEqual({ name: 'Ali' })
  })

  it.each([
    ['https://shop.example.uz/rahmat', 'https://shop.example.uz/rahmat'],
    ['javascript:alert(1)', null],
    [null, null],
  ])('returns the configured success page %s as %s', async (configured, expected) => {
    const webform = await findFirst()
    findFirst.mockResolvedValue({ ...webform, successRedirectUrl: configured })

    const response = await POST(submitRequest({ name: 'Ali' }), { params: Promise.resolve({ id: 'wf_1' }) })

    expect(await response.json()).toMatchObject({ success: true, successRedirectUrl: expected })
  })

  it('creates the deal in the workspace currency when the form uses a deals pipeline', async () => {
    await POST(submitRequest({ name: 'Ali' }), { params: Promise.resolve({ id: 'wf_1' }) })

    expect(tx.deal.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ leadId: 'lead_1', currency: 'UZS' }) })
    )
  })

  it.each([
    ['was deleted', { stageType: 'normal', deletedAt: new Date() }],
    ['became a won stage', { stageType: 'won', deletedAt: null }],
  ])('creates the deal in the first live stage when the configured stage %s', async (_label, stage) => {
    const webform = await findFirst()
    findFirst.mockResolvedValue({
      ...webform,
      stage: { id: 'stage_1', name: 'Eski', ...stage },
    })
    stageFindFirst.mockResolvedValue({ id: 'stage_live' })

    await POST(submitRequest({ name: 'Ali' }), { params: Promise.resolve({ id: 'wf_1' }) })

    expect(tx.lead.create.mock.calls[0]?.[0].data).toMatchObject({ status: 'NEW' })

    expect(tx.deal.create.mock.calls[0]?.[0].data).toMatchObject({ pipelineId: 'pipe_1', stageId: 'stage_live' })
    expect(enqueueWebformSideEffectsOutboxMock).toHaveBeenCalledWith(tx, expect.objectContaining({ stageId: 'stage_live' }))
  })

  it('keeps only a visible lead when the configured deals pipeline was deleted', async () => {
    const webform = await findFirst()
    findFirst.mockResolvedValue({
      ...webform,
      pipeline: { id: 'pipe_1', entityType: 'deals', deletedAt: new Date() },
      stage: { id: 'stage_1', name: 'Eski', stageType: 'normal', deletedAt: null },
    })

    const response = await POST(submitRequest({ name: 'Ali' }), { params: Promise.resolve({ id: 'wf_1' }) })

    expect(await response.json()).toMatchObject({ success: true, leadId: 'lead_1', dealId: null })
    expect(tx.lead.create.mock.calls[0]?.[0].data).toMatchObject({ status: 'NEW' })
    expect(tx.deal.create).not.toHaveBeenCalled()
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

  const context = { params: Promise.resolve({ id: 'wf_1' }) }

  function rawRequest(body: string, headers: Record<string, string> = {}) {
    return new NextRequest('http://localhost:3000/api/public/webforms/wf_1/submit', {
      method: 'POST',
      headers: { ...trustedHeaders, ...headers },
      body,
    })
  }

  it.each([
    ['the app URL is not configured', 500, () => vi.mocked(getAppUrlBase).mockReturnValueOnce('')],
    ['the visitor sent too many answers', 429, () => legacyRateLimit.mockResolvedValue({ isAllowed: false })],
    ['the captcha is not configured', 503, () => getTurnstileConfigErrorMock.mockReturnValue('captcha sozlanmagan')],
    ['the form is missing or disabled', 404, () => findFirst.mockResolvedValue(null)],
  ])('stores nothing when %s', async (_label, status, arrange) => {
    arrange()

    const response = await POST(submitRequest({ name: 'Ali' }), context)

    expect(response.status).toBe(status)
    expect(validateToken).not.toHaveBeenCalled()
    expect(transactionMock).not.toHaveBeenCalled()
  })

  it('limits answers per form and IP, and denies them while the limiter is down', async () => {
    await POST(submitRequest({ name: 'Ali' }), context)

    expect(legacyRateLimit).toHaveBeenCalledWith({
      key: 'webform:wf_1:127.0.0.1',
      limit: 5,
      windowSeconds: 600,
      onError: 'deny',
    })
    expect(findFirst.mock.calls[0]?.[0].where).toEqual({ id: 'wf_1', enabled: true, deletedAt: null })
  })

  it.each([
    ['broken JSON', '{', 400],
    ['a JSON string', '"salom"', 400],
    ['JSON null', 'null', 400],
    ['a body over 256 KB', JSON.stringify({ name: 'a'.repeat(256 * 1024) }), 413],
  ])('rejects %s before the token is spent', async (_label, body, status) => {
    const response = await POST(rawRequest(body), context)

    expect(response.status).toBe(status)
    expect(validateToken).not.toHaveBeenCalled()
  })

  it.each([
    ['no cookie', { cookie: 'other=1' }],
    ['no token header', { 'x-webform-submit-token': '' }],
  ])('rejects an answer with %s', async (_label, headers) => {
    const response = await POST(rawRequest('{"name":"Ali"}', headers as Record<string, string>), context)

    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: 'Invalid submission token' })
    expect(verifyTurnstileTokenMock).not.toHaveBeenCalled()
  })

  it('rejects an answer whose token does not match this visitor', async () => {
    validateToken.mockResolvedValue(false)

    const response = await POST(rawRequest('{"name":"Ali"}', { 'user-agent': 'vitest-agent' }), context)

    expect(response.status).toBe(403)
    expect(validateToken).toHaveBeenCalledWith({
      token: 'token',
      webformId: 'wf_1',
      origin: 'http://localhost:3000',
      userAgent: 'vitest-agent',
      cookieValue: 'cookie-value',
      ipAddress: '127.0.0.1',
    })
    expect(verifyTurnstileTokenMock).not.toHaveBeenCalled()
    expect(transactionMock).not.toHaveBeenCalled()
  })

  it.each([[undefined], [42]])('checks the captcha with an empty token when the visitor sent %s', async (turnstileToken) => {
    verifyTurnstileTokenMock.mockResolvedValue({ success: false, errorCodes: ['missing-input-response'] })

    const response = await POST(submitRequest({ name: 'Ali', turnstileToken }), context)

    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({
      error: 'Human verification failed',
      details: ['missing-input-response'],
    })
    expect(verifyTurnstileTokenMock.mock.calls[0]?.[0]).toBe('')
  })

  it('answers a honeypot bot with success but stores nothing', async () => {
    const response = await POST(submitRequest({ name: 'Bot', _hp_: 'x' }), context)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ success: true, message: 'Submission received' })
    expect(transactionMock).not.toHaveBeenCalled()
  })

  it('accepts a person who left the honeypot empty', async () => {
    const response = await POST(submitRequest({ name: 'Ali', _hp_: '' }), context)

    expect(await response.json()).toMatchObject({ success: true, leadId: 'lead_1' })
  })

  it.each([
    [{ name: '  ', full_name: ' Ali Valiyev ', firstName: 'Ali' }, 'Ali Valiyev'],
    [{ name: 5, full_name: '', firstName: ' Ali ' }, 'Ali'],
    [{ name: null, full_name: 1, firstName: ' ' }, 'Webform lid'],
  ])('derives the lead name from %o', async (body, expected) => {
    const webform = await findFirst()
    findFirst.mockResolvedValue({ ...webform, fieldsJson: null })

    await POST(submitRequest(body), context)

    expect(tx.lead.create.mock.calls[0]?.[0].data).toMatchObject({ name: expected, title: `Web-form: ${expected}` })
  })

  it.each([
    [{ tel: '90 123 45 67' }, '+998901234567'],
    [{ phone: '+998901234567', tel: '91 000 00 00' }, '+998901234567'],
    [{ phone: 901234567, tel: 901234567 }, null],
  ])('reads the phone from %o', async (body, expected) => {
    const response = await POST(submitRequest({ name: 'Ali', ...body }), context)

    expect(response.status).toBe(200)
    expect(tx.lead.create.mock.calls[0]?.[0].data).toMatchObject({ phone: expected })
  })

  it('hides the reason of a failed save', async () => {
    const failure = new Error('relation secret_table does not exist')
    transactionMock.mockRejectedValue(failure)

    const response = await POST(submitRequest({ name: 'Ali' }), context)

    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: 'Submission failed. Please try again.' })
    expect(response.headers.get('access-control-allow-origin')).toBe('http://localhost:3000')
    expect(logger.error).toHaveBeenCalledWith({ err: failure, webformId: 'wf_1' }, 'Webform submission error')
  })
})

describe('OPTIONS /api/public/webforms/[id]/submit', () => {
  const preflight = (origin: string) =>
    OPTIONS(
      new NextRequest('http://localhost:3000/api/public/webforms/wf_1/submit', { method: 'OPTIONS', headers: { origin } })
    )

  it('allows only the app origin', async () => {
    const trusted = await preflight('http://localhost:3000')
    expect(trusted.status).toBe(200)
    expect(trusted.headers.get('access-control-allow-origin')).toBe('http://localhost:3000')
    expect(trusted.headers.get('access-control-allow-headers')).toBe('Content-Type, X-Webform-Submit-Token')

    const foreign = await preflight('https://evil.example')
    expect(foreign.status).toBe(403)
    expect(foreign.headers.get('access-control-allow-origin')).toBeNull()
  })

  it('reports a missing app URL', async () => {
    vi.mocked(getAppUrlBase).mockReturnValueOnce('')

    expect((await preflight('http://localhost:3000')).status).toBe(500)
  })
})
