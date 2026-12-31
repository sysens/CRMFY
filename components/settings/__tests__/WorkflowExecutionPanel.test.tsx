import { cleanup, render, screen } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { afterEach, expect, it, vi } from 'vitest'

import { WorkflowExecutionPanel } from '@/components/settings/workflows/WorkflowExecutionPanel'

vi.mock('@/components/workflows/PendingWorkflowRequests', () => ({ PendingWorkflowRequests: () => null }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const execution = {
  id: 'ex-1',
  workflowId: 'wf-1',
  workflowName: 'Email',
  status: 'failed',
  entityType: 'deal',
  entityId: 'deal-1',
  startedAt: '2026-05-01T09:00:00.000Z',
  completedAt: '2026-05-01T09:00:01.000Z',
  error: 'Email yuborilmadi: SMTP',
}

function renderPanel(item: object) {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ executions: [item] })))
  render(<SWRConfig value={{ provider: () => new Map() }}><WorkflowExecutionPanel /></SWRConfig>)
}

it('shows why a run failed', async () => {
  renderPanel(execution)

  expect(await screen.findByText('Email yuborilmadi: SMTP')).toBeTruthy()
  expect(screen.getByText('Xato')).toBeTruthy()
  expect(screen.getByText(/^Bitim • /)).toBeTruthy()
})

it('links the record and shows what people answered', async () => {
  const answeredAt = '2026-05-01T10:00:00.000Z'
  renderPanel({
    ...execution,
    entityTitle: 'Kirish bitimi',
    answers: [
      { id: 'f-1', title: 'Yopish sababi', decision: null, text: 'Izoh - Juda qimmat ekan', userName: 'Aziza', answeredAt },
      { id: 'a-1', title: 'Chegirma 20%', decision: 'approved', text: 'mayli', userName: null, answeredAt },
      { id: 'a-2', title: null, decision: 'rejected', text: null, userName: null, answeredAt },
    ],
  })

  expect((await screen.findByRole('link', { name: 'Kirish bitimi' })).getAttribute('href')).toBe('/deals?id=deal-1')
  const answers = ['Yopish sababi', 'Chegirma 20%', 'Tasdiqlash'].map((title) => screen.getByText(title).parentElement?.textContent)
  expect(answers[0]).toMatch(/^Yopish sababi: Izoh - Juda qimmat ekan • Aziza • /)
  expect(answers[1]).toMatch(/^Chegirma 20%: tasdiqlandi, izoh: mayli • /)
  expect(answers[2]).toMatch(/^Tasdiqlash: rad etildi • /)
})
