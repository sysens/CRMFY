import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { ConversationFilterTabs } from '../ChatHeader'

afterEach(cleanup)

it.each([
  { unreadOnly: false, otherViewOpen: false, all: 'true', unread: 'false' },
  { unreadOnly: true, otherViewOpen: false, all: 'false', unread: 'true' },
  { unreadOnly: false, otherViewOpen: true, all: 'false', unread: 'false' },
])('marks only the open list as selected: $unreadOnly / $otherViewOpen', ({ unreadOnly, otherViewOpen, all, unread }) => {
  render(
    <ConversationFilterTabs
      unreadOnly={unreadOnly}
      otherViewOpen={otherViewOpen}
      totalCount={4}
      unreadCount={1}
      selectedProvider="all"
      providerOptions={[]}
      onShowAll={vi.fn()}
      onShowUnread={vi.fn()}
      onProviderChange={vi.fn()}
    />
  )

  expect(screen.getByRole('button', { name: /Barchasi/ }).getAttribute('aria-pressed')).toBe(all)
  expect(screen.getByRole('button', { name: /O'qilmagan/ }).getAttribute('aria-pressed')).toBe(unread)
})
