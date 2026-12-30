import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const { findFirst, updateMany, emitEvent, recordTimelineEvent } = vi.hoisted(() => ({
  findFirst: vi.fn(),
  updateMany: vi.fn(),
  emitEvent: vi.fn(async () => undefined),
  recordTimelineEvent: vi.fn(async () => null),
}))

vi.mock('@/lib/server/db', () => ({ prisma: { crmEntityDetails: { findFirst, updateMany } } }))
vi.mock('@/lib/server/events', () => ({ emitEvent, recordTimelineEvent }))

import { GET } from '../route'

const values = { qrCodeId: 'CRM-1', label: 'Kirish', purpose: 'checkin', dealId: 'deal-1', usedAt: null as string | null }
const row = { id: 'row-1', workspaceId: 'ws-1', updatedAt: new Date('2026-12-01T00:00:00Z'), valuesJson: values }

const open = (query = '') =>
  GET(new NextRequest(`https://crmfy.test/api/public/qr/row-1${query}`), { params: Promise.resolve({ id: 'row-1' }) })

describe('public QR code', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    findFirst.mockResolvedValue(row)
    updateMany.mockResolvedValue({ count: 1 })
  })

  it('reports the first scan to the automations of the deal', async () => {
    const res = await open()

    expect(res.status).toBe(200)
    expect(findFirst.mock.calls[0]?.[0].where).toEqual({ id: 'row-1', entityType: 'automation_qr_code' })
    expect(updateMany.mock.calls[0]?.[0].data.valuesJson).toMatchObject({ dealId: 'deal-1', usedAt: expect.any(String) })
    expect(emitEvent).toHaveBeenCalledTimes(1)
    expect(emitEvent).toHaveBeenCalledWith({
      name: 'qr_code.used',
      workspaceId: 'ws-1',
      entityType: 'deal',
      entityId: 'deal-1',
      payload: { dealId: 'deal-1', qrCodeId: 'CRM-1', purpose: 'checkin' },
    })
    expect(recordTimelineEvent).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceId: 'ws-1', entityType: 'deal', entityId: 'deal-1', type: 'qr_code.used' })
    )
  })

  it('does not repeat the event for a used code or a parallel scan', async () => {
    updateMany.mockResolvedValueOnce({ count: 0 })
    expect((await open()).status).toBe(200)

    findFirst.mockResolvedValue({ ...row, valuesJson: { ...values, usedAt: '2026-12-01T00:00:00Z' } })
    expect((await open()).status).toBe(200)

    expect(updateMany).toHaveBeenCalledTimes(1)
    expect(emitEvent).not.toHaveBeenCalled()
  })

  it('shows the printable image without marking the code as used', async () => {
    const res = await open('?image=1')

    expect(res.headers.get('content-type')).toBe('image/svg+xml')
    expect(await res.text()).toContain('<svg')
    expect(updateMany).not.toHaveBeenCalled()
    expect(emitEvent).not.toHaveBeenCalled()
  })

  it('returns 404 for an unknown code', async () => {
    findFirst.mockResolvedValue(null)
    expect((await open()).status).toBe(404)
  })
})
