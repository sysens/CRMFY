import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SWRConfig } from 'swr'

vi.mock('@/lib/client/use-pusher', () => ({ usePusher: vi.fn() }))
vi.mock('next/image', () => ({ default: () => null }))
vi.mock('@/components/animate-ui/components/radix/sidebar', () => {
  const Box = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>
  return {
    Sidebar: Box,
    SidebarContent: Box,
    SidebarGroup: Box,
    SidebarGroupLabel: Box,
    SidebarHeader: Box,
    SidebarMenu: Box,
    SidebarMenuBadge: Box,
    SidebarMenuButton: ({ children, onClick }: { children?: React.ReactNode; onClick?: () => void }) => (
      <button onClick={onClick}>{children}</button>
    ),
    SidebarMenuItem: Box,
    SidebarRail: () => null,
    useSidebar: () => ({ setOpenMobile: vi.fn(), isMobile: false }),
  }
})

import { ThemeAccentProvider } from '@/components/theme-accent-provider'
import { Sidebar } from '../Sidebar'

const ME = {
  user: { id: 'u1', isAdmin: false },
  workspace: { id: 'ws1', name: 'Markaz' },
  membership: { role: 'custom' },
}

/** URL bo'yicha javob; qiymat null bo'lsa — 500 */
let responses: Record<string, unknown>
const fetchMock = vi.fn(async (url: string) =>
  responses[url] ? Response.json(responses[url]) : new Response(null, { status: 500 })
)
const callsTo = (url: string) => fetchMock.mock.calls.filter(([called]) => called === url).length

const app = (page: React.ReactNode) => (
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, errorRetryInterval: 5 }}>
    <ThemeAccentProvider>{page}</ThemeAccentProvider>
  </SWRConfig>
)

function renderSidebar(onNavigate = vi.fn()) {
  render(app(<Sidebar currentView="leads" onNavigate={onNavigate} />))
  return onNavigate
}

describe('Sidebar data shared through SWR', () => {
  beforeEach(() => {
    fetchMock.mockClear()
    vi.stubGlobal('fetch', fetchMock)
    responses = {
      '/api/me': ME,
      '/api/me/permissions': { permissions: { inbox: { view: true } } },
      '/api/inbox/unread-count': { totalUnread: 3 },
    }
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('asks for permissions again after a failure instead of leaving the menu empty', async () => {
    responses['/api/me/permissions'] = null
    renderSidebar()
    await screen.findByText('Markaz')
    expect(screen.queryByText('Xabarlar')).toBeNull()

    responses['/api/me/permissions'] = { permissions: { inbox: { view: true } } }
    await screen.findByText('Xabarlar', undefined, { timeout: 3000 })
  })

  it('keeps the menu when the profile refetch fails', async () => {
    renderSidebar()
    await screen.findByText('Markaz')

    responses['/api/me'] = null
    const before = callsTo('/api/me')
    act(() => void window.dispatchEvent(new Event('crm:profile-updated')))
    expect(screen.getByText('Markaz')).toBeTruthy()

    await waitFor(() => expect(callsTo('/api/me')).toBeGreaterThan(before))
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(screen.getByText('Markaz')).toBeTruthy()
  })

  it.each([401, 500])('loads the menu after signing in without a reload when the public page got %s', async (status) => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status }))
    const { rerender } = render(app(null))
    await waitFor(() => expect(callsTo('/api/me')).toBe(1))
    await act(async () => {})

    rerender(app(<Sidebar currentView="leads" onNavigate={vi.fn()} />))
    await screen.findByText('Markaz')
  })

  it('refreshes the unread badge every minute without realtime events', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    renderSidebar()
    await screen.findByText('3')

    responses['/api/inbox/unread-count'] = { totalUnread: 7 }
    await act(() => vi.advanceTimersByTimeAsync(60_000))
    await screen.findByText('7')
  })

  it('does not ask for the unread count without the inbox right', async () => {
    responses['/api/me/permissions'] = { permissions: { inbox: { view: false }, leads: { view: true } } }
    renderSidebar()
    await screen.findByText('Lidlar')
    expect(callsTo('/api/inbox/unread-count')).toBe(0)
  })

  it('opens the dashboard from the workspace name', async () => {
    const onNavigate = renderSidebar()
    fireEvent.click(await screen.findByText('Markaz'))
    expect(onNavigate).toHaveBeenCalledWith('desktop')
  })
})
