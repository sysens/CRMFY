import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const { findFirst, docUpdate, emitEvent, recordTimelineEvent } = vi.hoisted(() => ({
  findFirst: vi.fn(),
  docUpdate: vi.fn(async () => ({ count: 1 })),
  emitEvent: vi.fn(async () => undefined),
  recordTimelineEvent: vi.fn(async () => null),
}))

vi.mock('@/lib/server/db', () => ({
  prisma: { crmDocument: { findFirst, updateMany: docUpdate } },
}))
vi.mock('@/lib/server/events', () => ({ emitEvent, recordTimelineEvent }))
vi.mock('@/lib/server/services/analytics/workspace-time-zone', () => ({
  getWorkspaceTimeZone: async () => 'Asia/Tashkent',
}))

import { GET, POST } from '../route'

const DOC = {
  id: 'doc-1',
  workspaceId: 'ws-1',
  dealId: 'deal-1',
  title: 'Contract',
  status: 'viewed',
  fileUrl: null,
  publicUrl: null,
  valuesJson: null as Record<string, string> | null,
  templateId: null,
  createdByUserId: null,
  viewedAt: new Date(),
  senderSignedAt: null as Date | null,
  recipientSignedAt: null as Date | null,
}

const params = { params: Promise.resolve({ token: 'tok' }) }

function sign(role: string) {
  return new NextRequest('https://crmfy.test/api/public/documents/tok', {
    method: 'POST',
    body: JSON.stringify({ role }),
  })
}

describe('public document signing', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    findFirst.mockResolvedValue({ ...DOC })
  })

  it('does not allow signing as sender through the public token', async () => {
    const res = await POST(sign('sender'), params)

    expect(res.status).toBe(403)
    expect(docUpdate).not.toHaveBeenCalled()
    expect(emitEvent).not.toHaveBeenCalled()
  })

  it('allows the recipient to sign', async () => {
    const res = await POST(sign('recipient'), params)
    const data = await res.json()

    expect(res.status).toBe(200)
    expect(data.status).toBe('recipient_signed')
    expect(docUpdate).toHaveBeenCalledOnce()
    expect(emitEvent).toHaveBeenCalledWith(expect.objectContaining({ name: 'document.recipient_signed' }))
    expect(recordTimelineEvent).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceId: 'ws-1', entityType: 'deal', entityId: 'deal-1', type: 'document.recipient_signed' })
    )
  })

  it('is idempotent for an already signed recipient (no duplicate events)', async () => {
    findFirst.mockResolvedValue({ ...DOC, recipientSignedAt: new Date() })

    const res = await POST(sign('recipient'), params)

    expect(res.status).toBe(200)
    expect(docUpdate).not.toHaveBeenCalled()
    expect(emitEvent).not.toHaveBeenCalled()
  })

  it('emits no events when a parallel request has already signed the document', async () => {
    docUpdate.mockResolvedValueOnce({ count: 0 })

    const res = await POST(sign('recipient'), params)

    expect(res.status).toBe(200)
    expect(docUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'doc-1', workspaceId: 'ws-1', recipientSignedAt: null } })
    )
    expect(emitEvent).not.toHaveBeenCalled()
  })

  it('shows the document text and a sign button to the recipient', async () => {
    findFirst.mockResolvedValue({
      ...DOC,
      status: 'sent_for_signature',
      valuesJson: { content: 'Shartnoma <b>matni</b>' },
    })

    const html = await (await GET(new NextRequest('https://crmfy.test/api/public/documents/tok'), params)).text()

    expect(html).toContain('Shartnoma &lt;b&gt;matni&lt;/b&gt;')
    expect(html).not.toContain('PDF fayl hali biriktirilmagan')
    expect(html).toContain('<form method="post">')
    expect(html).toContain('name="role" value="recipient"')
  })

  it('signs from the page form and returns to the page, which then shows the signed state', async () => {
    const res = await POST(
      new NextRequest('https://crmfy.test/api/public/documents/tok', {
        method: 'POST',
        body: new URLSearchParams({ role: 'recipient' }),
      }),
      params
    )

    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe('/api/public/documents/tok')
    expect(docUpdate).toHaveBeenCalledOnce()

    findFirst.mockResolvedValue({ ...DOC, status: 'recipient_signed', recipientSignedAt: new Date('2026-12-28T20:00:00Z') })
    const html = await (await GET(new NextRequest('https://crmfy.test/api/public/documents/tok'), params)).text()
    expect(html).toContain('Hujjat imzolangan:</strong> 2026-12-29')
    expect(html).not.toContain('<form')
  })

  it('still validates the role value', async () => {
    const res = await POST(sign('admin'), params)
    expect(res.status).toBe(400)
  })
})
