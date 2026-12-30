import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/server/db', () => ({
  prisma: {
    savedReport: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    deal: {
      findMany: vi.fn(),
      count: vi.fn(),
    },
    contact: {
      findMany: vi.fn(),
    },
    application: {
      findMany: vi.fn(),
    },
  },
}))

vi.mock('@/lib/server/logger', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}))

describe('ReportService scoping', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('lets an admin manage public reports of others, and everyone else only their own', async () => {
    const { prisma } = await import('@/lib/server/db')
    const { reportService } = await import('@/lib/server/services/report/report.service')
    vi.mocked(prisma.savedReport.findFirst).mockResolvedValueOnce({ id: 'report-1' } as never)
    vi.mocked(prisma.savedReport.findFirst).mockResolvedValueOnce(null)

    expect(await reportService.delete('report-1', 'ws-1', 'user-1', true)).toBe(true)
    expect(await reportService.delete('report-1', 'ws-1', 'user-1')).toBe(false)

    const wheres = vi.mocked(prisma.savedReport.findFirst).mock.calls.map(([args]) => args?.where)
    expect(wheres).toEqual([
      { id: 'report-1', workspaceId: 'ws-1', OR: [{ creatorId: 'user-1' }, { isPublic: true }] },
      { id: 'report-1', workspaceId: 'ws-1', creatorId: 'user-1' },
    ])
    expect(prisma.savedReport.delete).toHaveBeenCalledTimes(1)
  })

  it('saves a changed report type', async () => {
    const { prisma } = await import('@/lib/server/db')
    const { reportService } = await import('@/lib/server/services/report/report.service')
    vi.mocked(prisma.savedReport.findFirst).mockResolvedValue({ id: 'report-1' } as never)

    await reportService.update('report-1', 'ws-1', 'user-1', { type: 'CHART' })

    expect(prisma.savedReport.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ type: 'CHART' }) })
    )
  })

  it('filters inaccessible public reports by entity in findMany', async () => {
    const { prisma } = await import('@/lib/server/db')
    const { reportService } = await import('@/lib/server/services/report/report.service')

    vi.mocked(prisma.savedReport.findMany).mockResolvedValue([
      {
        id: 'report-deals',
        creatorId: 'user-2',
        isPublic: true,
        config: { entity: 'deals' },
      },
      {
        id: 'report-contacts',
        creatorId: 'user-2',
        isPublic: true,
        config: { entity: 'contacts' },
      },
    ] as never)

    const reports = await reportService.findMany('ws-1', 'user-1', ['deals'])

    expect(reports.map((report) => report.id)).toEqual(['report-deals'])
  })

  it('applies owner scoping to deal reports when view_all is missing', async () => {
    const { prisma } = await import('@/lib/server/db')
    const { reportService } = await import('@/lib/server/services/report/report.service')

    vi.mocked(prisma.savedReport.findFirst).mockResolvedValue({
      id: 'report-deals',
      name: 'Deals report',
      type: 'table',
      config: { entity: 'deals', filters: [] },
    } as never)
    vi.mocked(prisma.deal.findMany).mockResolvedValue([])
    vi.mocked(prisma.savedReport.update).mockResolvedValue({ id: 'report-deals' } as never)

    await reportService.run('report-deals', 'ws-1', 'user-1', {
      allowedEntities: ['deals'],
      canViewAllContacts: true,
      canViewAllDeals: false,
      userId: 'user-1',
    })

    expect(vi.mocked(prisma.deal.findMany)).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          workspaceId: 'ws-1',
          deletedAt: null,
          ownerId: 'user-1',
        }),
      })
    )
  })

  it('loads the newest 1000 deals and returns how many match in total', async () => {
    const { prisma } = await import('@/lib/server/db')
    const { reportService } = await import('@/lib/server/services/report/report.service')
    vi.mocked(prisma.savedReport.findFirst).mockResolvedValue({
      id: 'report-deals',
      name: 'Deals report',
      type: 'table',
      config: { entity: 'deals', filters: [] },
    } as never)
    vi.mocked(prisma.deal.count).mockResolvedValue(5000)
    const scope = { allowedEntities: ['deals'] as const, canViewAllContacts: true, canViewAllDeals: false, userId: 'user-1' }

    vi.mocked(prisma.deal.findMany).mockResolvedValueOnce(Array(1000).fill({ id: 'deal' }))
    const cut = await reportService.run('report-deals', 'ws-1', 'user-1', scope)

    expect(cut?.total).toBe(5000)
    const query = vi.mocked(prisma.deal.findMany).mock.calls[0][0]
    expect(query).toMatchObject({ orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1000 })
    expect(prisma.deal.count).toHaveBeenCalledWith({ where: query?.where })

    vi.mocked(prisma.deal.findMany).mockResolvedValueOnce([{ id: 'deal' }] as never)
    expect((await reportService.run('report-deals', 'ws-1', 'user-1', scope))?.total).toBe(1)
    expect(prisma.deal.count).toHaveBeenCalledTimes(1)
  })

  it('applies owner scoping to contact reports when view_all is missing', async () => {
    const { prisma } = await import('@/lib/server/db')
    const { reportService } = await import('@/lib/server/services/report/report.service')

    vi.mocked(prisma.savedReport.findFirst).mockResolvedValue({
      id: 'report-contacts',
      name: 'Contacts report',
      type: 'table',
      config: { entity: 'contacts', filters: [] },
    } as never)
    vi.mocked(prisma.contact.findMany).mockResolvedValue([])
    vi.mocked(prisma.savedReport.update).mockResolvedValue({ id: 'report-contacts' } as never)

    await reportService.run('report-contacts', 'ws-1', 'user-1', {
      allowedEntities: ['contacts'],
      canViewAllContacts: false,
      canViewAllDeals: true,
      userId: 'user-1',
    })

    expect(vi.mocked(prisma.contact.findMany)).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          workspaceId: 'ws-1',
          deletedAt: null,
          ownerId: 'user-1',
        }),
      })
    )
  })

  it('leaves applications of trashed contacts out of application reports', async () => {
    const { prisma } = await import('@/lib/server/db')
    const { reportService } = await import('@/lib/server/services/report/report.service')

    vi.mocked(prisma.savedReport.findFirst).mockResolvedValue({
      id: 'report-applications',
      name: 'Applications report',
      type: 'table',
      config: { entity: 'applications', filters: [] },
    } as never)
    vi.mocked(prisma.application.findMany).mockResolvedValue([])
    vi.mocked(prisma.savedReport.update).mockResolvedValue({ id: 'report-applications' } as never)

    await reportService.run('report-applications', 'ws-1', 'user-1', {
      allowedEntities: ['applications'],
      canViewAllContacts: true,
      canViewAllDeals: true,
      userId: 'user-1',
    })

    expect(vi.mocked(prisma.application.findMany)).toHaveBeenCalledWith(
      expect.objectContaining({ where: { workspaceId: 'ws-1', contact: { deletedAt: null } } })
    )
  })
})
