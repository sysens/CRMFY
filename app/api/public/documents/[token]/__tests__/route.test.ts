import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const { findFirst, docUpdate, emitEvent, recordTimelineEvent, openStoredFile } = vi.hoisted(() => ({
  openStoredFile: vi.fn(),
  findFirst: vi.fn(),
  docUpdate: vi.fn(async () => ({ count: 1 })),
  emitEvent: vi.fn(async () => undefined),
  recordTimelineEvent: vi.fn(async () => null),
}))

vi.mock('@/lib/server/db', () => ({
  prisma: { crmDocument: { findFirst, updateMany: docUpdate } },
}))
vi.mock('@/lib/server/events', () => ({ emitEvent, recordTimelineEvent }))
vi.mock('@/lib/server/storage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/server/storage')>()),
  openStoredFile,
}))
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

describe('public document file', () => {
  const FILE = 'https://files.test/uploads/ws-1/0a1b/Shartnoma%201.pdf'
  const openLink = (query = '', headers?: HeadersInit) =>
    GET(new NextRequest(`https://crmfy.test/api/public/documents/tok${query}`, { headers }), params)

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('NEXT_PUBLIC_FILES_ORIGIN', 'https://files.test')
    findFirst.mockResolvedValue({ ...DOC, fileUrl: FILE })
    openStoredFile.mockImplementation(async () => ({ body: new Blob(['pdf']).stream(), contentType: 'application/pdf' }))
  })
  afterEach(() => vi.unstubAllEnvs())

  it('gives the file itself to a customer who is not signed in', async () => {
    const res = await openLink('', { Range: 'bytes=0-2' })

    expect(res.status).toBe(200)
    expect(res.headers.get('location')).toBeNull()
    expect(res.headers.get('content-type')).toBe('application/pdf')
    expect(await res.text()).toBe('pdf')
    expect(openStoredFile).toHaveBeenCalledWith('uploads/ws-1/0a1b/Shartnoma 1.pdf', 'bytes=0-2')
    // Xuddi shu manzil keyin imzolash sahifasi bo'ladi
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  it('opens the file from the signing page through the same link', async () => {
    findFirst.mockResolvedValue({ ...DOC, fileUrl: FILE, status: 'sent_for_signature' })

    const html = await (await openLink()).text()
    expect(html).toContain('<form method="post">')
    expect(html).toContain('href="?file=1"')
    expect(html).not.toContain('files.test')
    expect(await (await openLink('?file=1')).text()).toBe('pdf')
  })

  it.each([
    ['another site', 'https://docs.example.com/uploads/ws-1/a.pdf'],
    ['another company', 'https://files.test/uploads/ws-2/a.pdf'],
  ])('never reads a file of %s with the rights of this server', async (_name, fileUrl) => {
    findFirst.mockResolvedValue({ ...DOC, fileUrl })

    expect((await openLink()).headers.get('location')).toBe(fileUrl)
    expect(openStoredFile).not.toHaveBeenCalled()
  })

  it('shows a page, not JSON, when the file was deleted', async () => {
    openStoredFile.mockRejectedValue(Object.assign(new Error('gone'), { name: 'NoSuchKey' }))

    const res = await openLink()
    expect(res.status).toBe(404)
    expect(await res.text()).toContain('Hujjat fayli topilmadi')
  })
})
