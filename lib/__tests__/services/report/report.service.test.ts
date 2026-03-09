import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/server/db', () => ({
  prisma: {
    savedReport: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    deal: {
      findMany: vi.fn(),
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
})
