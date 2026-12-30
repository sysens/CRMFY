import React from 'react'
import { render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

import WebhookLogsPage from '../page'

afterEach(() => vi.unstubAllGlobals())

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
