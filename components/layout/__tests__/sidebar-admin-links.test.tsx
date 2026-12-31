import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const swrData = vi.hoisted(() => ({ current: {} as Record<string, unknown> }))

vi.mock('swr', () => ({
  default: (key: string) => ({ data: swrData.current[key], mutate: vi.fn() }),
  mutate: vi.fn(),
}))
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
    SidebarMenuButton: Box,
    SidebarMenuItem: Box,
    SidebarRail: Box,
    useSidebar: () => ({ setOpenMobile: vi.fn(), isMobile: false }),
  }
})

import { Sidebar } from '../Sidebar'

const ADMIN_LINKS = ['Admin panel', 'Savatcha', 'Audit jurnali', 'Webhook jurnali', 'Tizim admini']

function visibleAdminLinks(input: { isAdmin: boolean; role: 'admin' | 'custom'; settingsEdit?: boolean }) {
  swrData.current = {
    '/api/me': {
      user: { id: 'u1', isAdmin: input.isAdmin },
      workspace: { id: 'ws1', name: 'Test' },
      membership: { role: input.role },
    },
    '/api/me/permissions': { permissions: { settings: { edit: Boolean(input.settingsEdit) } } },
  }
  render(<Sidebar currentView="desktop" onNavigate={vi.fn()} />)
  return ADMIN_LINKS.filter((label) => screen.queryByText(label) !== null)
}

describe('Sidebar admin links match the API guards', () => {
  afterEach(cleanup)

  it('shows every workspace admin page to a workspace admin', () => {
    expect(visibleAdminLinks({ isAdmin: false, role: 'admin' })).toEqual([
      'Admin panel',
      'Savatcha',
      'Audit jurnali',
      'Webhook jurnali',
    ])
  })

  it('hides trash and audit from a platform admin who is only a member', () => {
    expect(visibleAdminLinks({ isAdmin: true, role: 'custom' })).toEqual(['Tizim admini'])
  })

  it('shows the webhook log to a custom role that may manage the workspace', () => {
    expect(visibleAdminLinks({ isAdmin: false, role: 'custom', settingsEdit: true })).toEqual(['Webhook jurnali'])
  })
})
