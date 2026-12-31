import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'

import { ConversationsSidebar } from '../ConversationsSidebar'

afterEach(cleanup)

function renderSidebar(props: Partial<ComponentProps<typeof ConversationsSidebar>> = {}) {
  const onRefresh = vi.fn()
  render(
    <ConversationsSidebar
      conversations={[]}
      totalCount={0}
      unreadCount={0}
      hasMoreConversations={false}
      loadingMoreConversations={false}
      selectedId={null}
      loading={false}
      searchQuery=""
      unreadOnly={false}
      showArchived={false}
      showBlocked={false}
      sourceFilter="all"
      sourceOptions={[]}
      onSelectConversation={vi.fn()}
      onSearchChange={vi.fn()}
      onSourceFilterChange={vi.fn()}
      onShowAll={vi.fn()}
      onShowUnread={vi.fn()}
      onShowArchived={vi.fn()}
      onShowBlocked={vi.fn()}
      onRefresh={onRefresh}
      onLoadMoreConversations={vi.fn()}
      onAction={vi.fn()}
      canEdit
      canDelete
      {...props}
    />
  )
  return onRefresh
}

it('tells a failed list apart from an empty one and lets the user retry', () => {
  renderSidebar()
  expect(screen.queryByRole('alert')).toBeNull()

  cleanup()
  const onRefresh = renderSidebar({ failed: true })
  expect(screen.getByRole('alert').textContent).toContain("Chatlarni yuklab bo'lmadi")
  fireEvent.click(screen.getByRole('button', { name: 'Qayta urinish' }))
  expect(onRefresh).toHaveBeenCalledTimes(1)
})

it('opens the search field only on request and closes it with the same button', () => {
  renderSidebar()
  const toggle = screen.getByRole('button', { name: 'Chatlarni qidirish' })
  expect(screen.queryByRole('searchbox')).toBeNull()

  fireEvent.click(toggle)
  expect(document.activeElement).toBe(screen.getByRole('searchbox'))

  // Bosish fokusni maydondan olmaydi: aks holda blur yopadi va click uni yana ochadi
  expect(fireEvent.mouseDown(toggle)).toBe(false)
  fireEvent.click(toggle)
  expect(screen.queryByRole('searchbox')).toBeNull()
})
