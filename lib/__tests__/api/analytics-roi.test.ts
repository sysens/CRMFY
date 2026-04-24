import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const findLeadSources = vi.fn()
const findDeals = vi.fn()
const groupMarketingSpend = vi.fn()
const findLeads = vi.fn()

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
  hasPermissionForAuth: vi.fn((_auth: { user?: { id?: string } }, permission: string) =>
    Promise.resolve(permission === 'deals:view_all' ? false : permission === 'leads:view_all' ? false : false)
  ),
}))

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

    findLeads.mockResolvedValue([])
  })

  it('includes source spend for limited users when they can see matching won deals', async () => {
    const req = new NextRequest('http://localhost:3000/api/analytics/roi')
    const { GET } = await import('@/app/api/analytics/roi/route')

    const response = await GET(req)
    const payload = await response.json()

    expect(response.status).toBe(200)
    expect(payload.roiData).toEqual([
      expect.objectContaining({
        source: 'Telegram',
        revenue: 200,
        spend: 50,
        profit: 150,
        dealCount: 1,
      }),
    ])
    expect(payload.metrics).toEqual(
      expect.objectContaining({
        totalRevenue: 200,
        totalSpend: 50,
        totalProfit: 150,
        overallRoi: 300,
        roas: 4,
        cac: 50,
        ltv: 200,
        newCustomers: 1,
      })
    )
  })
})
