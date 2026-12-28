import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const { findFirst, docUpdate, emitEvent } = vi.hoisted(() => ({
  findFirst: vi.fn(),
  docUpdate: vi.fn(async () => ({})),
  emitEvent: vi.fn(async () => undefined),
}))

vi.mock('@/lib/server/db', () => ({
  prisma: { crmDocument: { findFirst, update: docUpdate } },
}))
vi.mock('@/lib/server/events', () => ({ emitEvent }))

import { POST } from '../route'

const DOC = {
  id: 'doc-1',
  workspaceId: 'ws-1',
  dealId: 'deal-1',
  title: 'Contract',
  status: 'viewed',
  fileUrl: null,
  publicUrl: null,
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
  })

  it('is idempotent for an already signed recipient (no duplicate events)', async () => {
    findFirst.mockResolvedValue({ ...DOC, recipientSignedAt: new Date() })

    const res = await POST(sign('recipient'), params)

    expect(res.status).toBe(200)
    expect(docUpdate).not.toHaveBeenCalled()
    expect(emitEvent).not.toHaveBeenCalled()
  })

  it('still validates the role value', async () => {
    const res = await POST(sign('admin'), params)
    expect(res.status).toBe(400)
  })
})
