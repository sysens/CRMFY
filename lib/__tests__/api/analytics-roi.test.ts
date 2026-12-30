import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const findLeadSources = vi.fn()
const findDeals = vi.fn()
const groupMarketingSpend = vi.fn()
const countMarketingSpend = vi.fn()
const findLeads = vi.fn()
const hasPermissionForAuth = vi.fn()

vi.mock('@/lib/server/db', () => ({
  prisma: {
    leadSource: {
      findMany: findLeadSources,
    },
    deal: {
      findMany: findDeals,
    },
    marketingSpend: {
      groupBy: groupMarketingSpend,
      count: countMarketingSpend,
    },
    lead: {
      findMany: findLeads,
    },
  },
}))

vi.mock('@/lib/server/auth', () => ({
  getAuth: vi.fn(() =>
    Promise.resolve({
      user: { id: 'user-1' },
      workspace: { id: 'ws-1' },
      membership: { role: 'custom' },
    })
  ),
}))

vi.mock('@/lib/server/permissions', () => ({
  canViewAnalyticsForAuth: vi.fn(() => Promise.resolve(true)),
  hasResourceActionForAuth: vi.fn(() => Promise.resolve(true)),
  hasPermissionForAuth,
}))

vi.mock('@/lib/server/cache', () => ({
  withSWRCache: vi.fn((_key: string, _options: unknown, query: () => Promise<unknown>) => query()),
  getDashboardCacheVersion: vi.fn(() => Promise.resolve(0)),
}))

vi.mock('@/lib/server/services/analytics/workspace-time-zone', () => ({
  getWorkspaceDefaultCurrency: vi.fn(() => Promise.resolve('USD')),
  getWorkspaceTimeZone: vi.fn(() => Promise.resolve('UTC')),
}))

function grantPermissions(granted: string[]) {
  hasPermissionForAuth.mockImplementation((_auth: unknown, permission: string) =>
    Promise.resolve(granted.includes(permission))
  )
}

describe('Analytics ROI API', () => {
  beforeEach(() => {
    vi.clearAllMocks()

    findLeadSources.mockResolvedValue([
      { id: 'ls-1', name: 'Telegram', slug: 'telegram' },
    ])

    findDeals.mockResolvedValue([
      {
        id: 'deal-1',
        valueCents: 20000,
        currency: 'USD',
        ownerId: 'user-1',
        leadSourceId: 'ls-1',
        utmSource: 'telegram',
        contact: {
          leadSourceId: null,
          identities: [],
        },
      },
      {
        id: 'deal-2',
        valueCents: 900000,
        currency: 'UZS',
        ownerId: 'user-2',
        leadSourceId: 'ls-1',
        utmSource: 'telegram',
        contact: {
          leadSourceId: null,
          identities: [],
        },
      },
    ])

    groupMarketingSpend.mockResolvedValue([
      {
        utmSource: 'telegram',
        _sum: { amountCents: 5000 },
      },
    ])
    countMarketingSpend.mockResolvedValue(2)

    findLeads.mockResolvedValue([])
  })

  it('hides workspace marketing spend from limited users and scopes deals/leads to the user', async () => {
    grantPermissions([])
    findDeals.mockResolvedValue([
      {
        id: 'deal-1',
        valueCents: 20000,
        currency: 'USD',
        ownerId: 'user-1',
        leadSourceId: 'ls-1',
        utmSource: 'telegram',
        contact: { leadSourceId: null, identities: [] },
      },
    ])

    const req = new NextRequest('http://localhost:3000/api/analytics/roi')
    const { GET } = await import('@/app/api/analytics/roi/route')

    const response = await GET(req)
    const payload = await response.json()

    expect(response.status).toBe(200)
    expect(groupMarketingSpend).not.toHaveBeenCalled()
    expect(countMarketingSpend).not.toHaveBeenCalled()

    const dealArgs = findDeals.mock.calls[0]?.[0] as { where: Record<string, unknown> }
    expect(dealArgs.where.ownerId).toBe('user-1')
    expect(dealArgs.where.closedAt).toEqual({ gte: expect.any(Date) })
    const leadArgs = findLeads.mock.calls[0]?.[0] as { where: Record<string, unknown> }
    expect(leadArgs.where.ownerId).toBe('user-1')

    expect(payload.spendVisible).toBe(false)
    expect(payload.currency).toBe('USD')
    expect(payload.roiData).toEqual([
      expect.objectContaining({
        source: 'Telegram',
        revenue: 200,
        spend: 0,
        profit: 200,
        dealCount: 1,
      }),
    ])
    expect(payload.metrics).toEqual(
      expect.objectContaining({
        totalRevenue: 200,
        totalSpend: 0,
        overallRoi: 0,
        roas: 0,
        cac: 0,
        ltv: 200,
        newCustomers: 1,
      })
    )
  })

  it('compares workspace revenue with spend in the default currency for full-access users', async () => {
    grantPermissions(['deals:view_all', 'leads:view_all'])

    const req = new NextRequest('http://localhost:3000/api/analytics/roi')
    const { GET } = await import('@/app/api/analytics/roi/route')

    const response = await GET(req)
    const payload = await response.json()

    expect(response.status).toBe(200)
    const spendArgs = groupMarketingSpend.mock.calls[0]?.[0] as { where: Record<string, unknown> }
    expect(spendArgs.where.currency).toEqual({ in: ['USD'] })
    expect(spendArgs.where.workspaceId).toBe('ws-1')

    expect(payload.spendVisible).toBe(true)
    expect(payload.otherCurrencyDealCount).toBe(1)
    expect(payload.otherCurrencySpendCount).toBe(2)
    expect(payload.roiData).toEqual([
      expect.objectContaining({
        source: 'Telegram',
        revenue: 200,
        spend: 50,
        profit: 150,
        dealCount: 2,
      }),
    ])
    expect(payload.metrics).toEqual(
      expect.objectContaining({
        totalRevenue: 200,
        totalSpend: 50,
        totalProfit: 150,
        overallRoi: 300,
        roas: 4,
        cac: 25,
        ltv: 200,
        newCustomers: 2,
      })
    )
  })

  it('counts a returning customer once and keeps conversion within the leads of the period', async () => {
    grantPermissions(['deals:view_all', 'leads:view_all'])
    const contact = { leadSourceId: null, identities: [] }
    const deal = { currency: 'USD', ownerId: 'user-1', leadSourceId: 'ls-1', utmSource: null, contact }
    findDeals.mockResolvedValue([
      { ...deal, id: 'deal-1', valueCents: 20000, contactId: 'contact-1', leadId: 'lead-1' },
      { ...deal, id: 'deal-2', valueCents: 10000, contactId: 'contact-1', leadId: 'lead-1' },
      // Davrdan oldin kelgan lid va lidsiz yaratilgan bitim konversiyaga kirmaydi
      { ...deal, id: 'deal-3', valueCents: 30000, contactId: 'contact-2', leadId: 'lead-old' },
      { ...deal, id: 'deal-4', valueCents: 60000, contactId: null, leadId: null },
    ])
    const lead = { leadSourceId: 'ls-1', utmSource: null, contact: null }
    findLeads.mockResolvedValue([{ ...lead, id: 'lead-1' }, { ...lead, id: 'lead-2' }])
    const { GET } = await import('@/app/api/analytics/roi/route')

    const { metrics } = await (await GET(new NextRequest('http://localhost:3000/api/analytics/roi'))).json()

    expect(metrics).toMatchObject({ newCustomers: 3, ltv: 400, totalLeads: 2, conversionRate: 50 })
    expect(metrics.cac).toBeCloseTo(50 / 3, 2)
  })

  it('keeps revenue, leads and spend of a deleted source under its own name', async () => {
    grantPermissions(['deals:view_all', 'leads:view_all'])
    findLeadSources.mockResolvedValue([
      { id: 'ls-old', name: 'Instagram reklama', slug: 'instagram-reklama', deletedAt: new Date() },
      { id: 'ls-dup', name: 'Telegram eski', slug: 'telegram', deletedAt: new Date() },
      { id: 'ls-1', name: 'Telegram', slug: 'telegram', deletedAt: null },
    ])
    const deal = { currency: 'USD', ownerId: 'user-1', utmSource: null, contactId: null, leadId: null, contact: null }
    findDeals.mockResolvedValue([
      { ...deal, id: 'deal-1', valueCents: 20000, leadSourceId: 'ls-old' },
      { ...deal, id: 'deal-2', valueCents: 10000, leadSourceId: 'ls-dup' },
    ])
    groupMarketingSpend.mockResolvedValue([{ utmSource: 'Instagram reklama', _sum: { amountCents: 5000 } }])
    findLeads.mockResolvedValue([{ id: 'lead-1', leadSourceId: 'ls-old', utmSource: null, contact: null }])
    const { GET } = await import('@/app/api/analytics/roi/route')

    const payload = await (await GET(new NextRequest('http://localhost:3000/api/analytics/roi'))).json()

    expect(findLeadSources.mock.calls[0]?.[0].where).toEqual({ workspaceId: 'ws-1' })
    expect(payload.roiData).toEqual([
      expect.objectContaining({ source: "Instagram reklama (o'chirilgan)", revenue: 200, spend: 50 }),
      expect.objectContaining({ source: 'Telegram', revenue: 100, spend: 0 }),
    ])
    expect(payload.leadSourceData[0]).toMatchObject({ source: "Instagram reklama (o'chirilgan)", leadCount: 1 })
  })

  it('compares spend stored on UTC day bounds with the local calendar days of the period', async () => {
    grantPermissions(['deals:view_all', 'leads:view_all'])
    const { getWorkspaceTimeZone } = await import('@/lib/server/services/analytics/workspace-time-zone')
    vi.mocked(getWorkspaceTimeZone).mockResolvedValueOnce('Asia/Tashkent')
    const { GET } = await import('@/app/api/analytics/roi/route')

    await GET(new NextRequest('http://localhost:3000/api/analytics/roi?from=2026-01-01&to=2026-01-31'))

    // 31-dekabr 23:59:59.999Z da tugagan xarajat yanvar davriga tushmaydi
    expect(groupMarketingSpend.mock.calls[0]?.[0].where).toMatchObject({
      periodEnd: { gte: new Date('2026-01-01T00:00:00.000Z') },
      periodStart: { lte: new Date('2026-01-31T23:59:59.999Z') },
    })
    expect(findDeals.mock.calls[0]?.[0].where.closedAt).toEqual({
      gte: new Date('2025-12-31T19:00:00.000Z'),
      lte: new Date('2026-01-31T18:59:59.999Z'),
    })
  })

  it('rejects invalid or inverted date ranges with an Uzbek error', async () => {
    grantPermissions(['deals:view_all', 'leads:view_all'])
    const { GET } = await import('@/app/api/analytics/roi/route')

    const invalid = await GET(new NextRequest('http://localhost:3000/api/analytics/roi?from=not-a-date'))
    expect(invalid.status).toBe(400)
    expect((await invalid.json()).error).toBe("Boshlanish sanasi noto'g'ri formatda")

    const inverted = await GET(
      new NextRequest('http://localhost:3000/api/analytics/roi?from=2026-05-10&to=2026-05-01')
    )
    expect(inverted.status).toBe(400)
    expect((await inverted.json()).error).toBe("Boshlanish sanasi tugash sanasidan keyin bo'lishi mumkin emas")
    expect(findDeals).not.toHaveBeenCalled()
  })
})
