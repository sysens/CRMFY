import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const { findFirst, linkUpdate, transactionMock, emitEvent } = vi.hoisted(() => ({
  findFirst: vi.fn(),
  linkUpdate: vi.fn(async () => ({})),
  transactionMock: vi.fn(),
  emitEvent: vi.fn(async () => undefined),
}))

vi.mock('@/lib/server/db', () => ({
  prisma: {
    crmPaymentLink: { findFirst, update: linkUpdate },
    $transaction: transactionMock,
  },
}))
vi.mock('@/lib/server/events', () => ({ emitEvent }))

import { GET, POST } from '../route'

const LINK = {
  id: 'link-1',
  workspaceId: 'ws-1',
  dealId: 'deal-1',
  contactId: null,
  title: 'Invoice #1',
  description: null,
  amountCents: 10000,
  currency: 'USD',
  sourceType: 'invoice',
  sourceId: 'inv-1',
  status: 'opened',
  publicUrl: null,
  openedAt: new Date(),
  paidAt: null,
  expiresAt: null,
  createdByUserId: null,
}

const params = { params: Promise.resolve({ token: 'tok' }) }

describe('public payment link', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    findFirst.mockResolvedValue(LINK)
    transactionMock.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) =>
      callback({
        crmPayment: {
          findFirst: vi.fn(async () => null),
          create: vi.fn(async () => ({ id: 'payment-1' })),
        },
        crmPaymentLink: { update: vi.fn(async () => ({})) },
      })
    )
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('refuses to mark a link as paid when test mode is disabled (default)', async () => {
    const res = await POST(new NextRequest('https://crmfy.test/api/public/payments/tok', { method: 'POST' }), params)

    expect(res.status).toBe(404)
    expect(transactionMock).not.toHaveBeenCalled()
    expect(emitEvent).not.toHaveBeenCalled()
  })

  it('does not render the test payment button when test mode is disabled', async () => {
    const res = await GET(new NextRequest('https://crmfy.test/api/public/payments/tok'), params)
    const html = await res.text()

    expect(res.status).toBe(200)
    expect(html).not.toContain('<form')
    expect(html).not.toContain('Test to‘lovni yakunlash')
  })

  it('closes a link that was replaced by a newer one', async () => {
    vi.stubEnv('PUBLIC_PAYMENT_TEST_MODE', 'true')
    findFirst.mockResolvedValue({ ...LINK, status: 'cancelled' })

    const page = await GET(new NextRequest('https://crmfy.test/api/public/payments/tok'), params)
    expect(await page.text()).toContain('Bekor qilingan')

    const res = await POST(new NextRequest('https://crmfy.test/api/public/payments/tok', { method: 'POST' }), params)
    expect(res.status).toBe(410)
    expect(transactionMock).not.toHaveBeenCalled()
  })

  it('allows the manual test flow only when PUBLIC_PAYMENT_TEST_MODE=true', async () => {
    vi.stubEnv('PUBLIC_PAYMENT_TEST_MODE', 'true')

    const page = await GET(new NextRequest('https://crmfy.test/api/public/payments/tok'), params)
    expect(await page.text()).toContain('Test to‘lovni yakunlash')

    const res = await POST(new NextRequest('https://crmfy.test/api/public/payments/tok', { method: 'POST' }), params)
    expect(res.status).toBe(200)
    expect(transactionMock).toHaveBeenCalledOnce()
    expect(emitEvent).toHaveBeenCalled()
  })
})
