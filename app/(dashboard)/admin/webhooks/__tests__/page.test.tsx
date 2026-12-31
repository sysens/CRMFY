import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

import WebhookLogsPage from '../page'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('counts the records only when they were loaded', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: "Yuklab bo'lmadi" }, { status: 500 })))
  const { unmount } = render(<WebhookLogsPage />)

  expect(await screen.findByText("Yuklab bo'lmadi")).toBeTruthy()
  expect(screen.queryByText(/0 ta/)).toBeNull()
  unmount()

  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ logs: [], total: 0 })))
  render(<WebhookLogsPage />)

  expect(await screen.findByText('0 ta')).toBeTruthy()
})

it('marks a repeated event once and names the provider as the filter does', async () => {
  const log = { externalEventId: 'e-1', message: null, metadata: null, createdAt: '2026-01-01T00:00:00.000Z', deduped: true }
  const logs = [
    { ...log, id: 'l-1', provider: 'telegram', status: 'deduped' },
    { ...log, id: 'l-2', provider: 'form', status: 'processed' },
  ]
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ logs, total: 2 })))
  render(<WebhookLogsPage />)

  expect(await screen.findByText('Web forma')).toBeTruthy()
  expect(screen.getByText('Telegram')).toBeTruthy()
  // Har qatorda bittadan
  expect(screen.getAllByText('Takroriy')).toHaveLength(2)
})
