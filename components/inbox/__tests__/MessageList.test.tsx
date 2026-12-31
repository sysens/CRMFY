import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import type { Message } from '@/lib/types/inbox'
import { MessageList } from '../MessageList'

const message = (id: string, createdAt: Date) =>
  ({ id, text: id, direction: 'in', status: 'sent', createdAt: createdAt.toISOString() }) as Message

const list = (messages: Message[], loadingOlderMessages = false) => (
  <div data-message-scroll>
    <MessageList
      messages={messages}
      loading={false}
      hasMoreMessages
      loadingOlderMessages={loadingOlderMessages}
      onLoadOlderMessages={vi.fn()}
    />
  </div>
)

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

it('separates days once, in local time', () => {
  vi.useFakeTimers({ now: new Date(2026, 5, 15, 12) })
  render(
    list([
      message('old-year', new Date(2025, 11, 22, 10)),
      message('this-year', new Date(2026, 2, 3, 10)),
      message('yesterday', new Date(2026, 5, 14, 23, 59)),
      message('today-1', new Date(2026, 5, 15, 0, 1)),
      message('today-2', new Date(2026, 5, 15, 11)),
    ])
  )

  for (const label of ['22-dekabr, 2025', '3-mart', 'Kecha', 'Bugun']) {
    expect(screen.getAllByText(label)).toHaveLength(1)
  }
})

it('keeps the message being read in place when older ones are added above it', () => {
  let height = 1000
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(() => height)
  const day = (hour: number) => new Date(2026, 5, 15, hour)
  const view = render(list([message('b', day(10)), message('c', day(11))]))
  const scroller = view.container.querySelector('[data-message-scroll]')!
  scroller.scrollTop = 40

  view.rerender(list([message('b', day(10)), message('c', day(11))], true))
  height = 1600
  view.rerender(list([message('a', day(9)), message('b', day(10)), message('c', day(11))]))

  expect(scroller.scrollTop).toBe(640)
})
