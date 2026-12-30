import { cleanup, render, screen } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { afterEach, expect, it, vi } from 'vitest'

import { WorkflowExecutionPanel } from '@/components/settings/workflows/WorkflowExecutionPanel'

vi.mock('@/components/workflows/PendingWorkflowRequests', () => ({ PendingWorkflowRequests: () => null }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('shows why a run failed', async () => {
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
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ executions: [execution] })))
  render(<SWRConfig value={{ provider: () => new Map() }}><WorkflowExecutionPanel /></SWRConfig>)

  expect(await screen.findByText('Email yuborilmadi: SMTP')).toBeTruthy()
  expect(screen.getByText('Xato')).toBeTruthy()
  expect(screen.getByText(/^Bitim • /)).toBeTruthy()
})
