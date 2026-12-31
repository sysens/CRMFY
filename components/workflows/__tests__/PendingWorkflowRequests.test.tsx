import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PendingWorkflowRequests } from '@/components/workflows/PendingWorkflowRequests'
import { api } from '@/lib/client/api'

vi.mock('@/lib/client/api', () => ({ api: { request: vi.fn() } }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const base = {
  workflowId: 'wf-1',
  workflowName: 'Chegirma',
  entityType: 'deal',
  entityTitle: 'Ali - Turkiya',
  description: null,
  targetUserName: null,
  requestedAt: '2026-05-01T09:00:00.000Z',
}
let items: unknown[] = []

function renderList() {
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <PendingWorkflowRequests />
    </SWRConfig>
  )
}

/** Yuborilgan so'rovlar: [url, body]. */
function posts() {
  return vi.mocked(api.request).mock.calls
    .filter(([, options]) => options?.method === 'POST')
    .map(([url, options]) => [url, JSON.parse(String(options?.body))])
}

describe('PendingWorkflowRequests', () => {
  beforeEach(() => {
    vi.mocked(api.request).mockReset()
    vi.mocked(api.request).mockImplementation(async (_url, options) => {
      if (options?.method === 'POST') items = []
      return { items }
    })
  })
  afterEach(cleanup)

  it('rejects an approval with the typed note and removes it from the list', async () => {
    items = [{ ...base, kind: 'approval', id: 'approval-1', title: '20% chegirma', formSchema: null }]
    renderList()

    await screen.findByText('20% chegirma')
    fireEvent.change(screen.getByLabelText('Izoh (ixtiyoriy)'), { target: { value: "Juda ko'p" } })
    fireEvent.click(screen.getByRole('button', { name: 'Rad etish' }))

    await waitFor(() => expect(screen.queryByText('20% chegirma')).toBeNull())
    expect(posts()).toEqual([['/api/workflows/wf-1/reject', { approvalId: 'approval-1', note: "Juda ko'p" }]])
  })

  it('submits the fields of the form schema by key', async () => {
    items = [{
      ...base,
      kind: 'form',
      id: 'form-1',
      title: 'Sabab',
      formSchema: { fields: [{ key: 'reason', label: 'Nega?' }, { id: 'days', label: 'Necha kun', type: 'number', required: false }] },
    }]
    renderList()

    expect((await screen.findByLabelText<HTMLInputElement>('Nega?')).required).toBe(true)
    expect(screen.getByLabelText<HTMLInputElement>('Necha kun').required).toBe(false)
    fireEvent.change(screen.getByLabelText('Nega?'), { target: { value: 'Bayram' } })
    fireEvent.change(screen.getByLabelText('Necha kun'), { target: { value: 'uch' } })
    fireEvent.click(screen.getByRole('button', { name: 'Yuborish' }))
    expect(posts()).toEqual([])

    fireEvent.change(screen.getByLabelText('Necha kun'), { target: { value: '1 200,5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Yuborish' }))

    await waitFor(() => expect(posts()).toEqual([
      ['/api/workflows/wf-1/submit-form', { formRequestId: 'form-1', submission: { reason: 'Bayram', days: '1200.5' } }],
    ]))
  })
})
