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
