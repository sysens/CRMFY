import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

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

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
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

it('joins messages sent one after another by the same side', () => {
  const at = (minute: number, second = 0) => new Date(2026, 5, 15, 10, minute, second)
  const { container } = render(
    list([
      message('first', at(0)),
      message('second', at(1)),
      { ...message('reply', at(1, 30)), direction: 'out' },
      message('later', at(9)),
    ])
  )
  // Dumcha faqat guruhning oxirgi pufagida bo'ladi
  const bubbles = [...container.querySelectorAll('[class*="group/bubble"]')]
  expect(bubbles.map((bubble) => bubble.querySelectorAll('svg[viewBox="0 0 11 20"]').length)).toEqual([0, 1, 1, 1])
})

it('stays on the last message when a narrower chat makes the browser move the list', () => {
  let height = 1000
  let notifyResize = () => {}
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(() => height)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        notifyResize = callback
      }
      observe() {}
      disconnect() {}
    }
  )
  const view = render(list([message('a', new Date(2026, 5, 15, 10))]))
  const scroller = view.container.querySelector('[data-message-scroll]')!

  height = 1200
  scroller.scrollTop = 1020
  scroller.dispatchEvent(new Event('scroll'))
  notifyResize()
  expect(scroller.scrollTop).toBe(1200)

  scroller.scrollTop = 300
  scroller.dispatchEvent(new Event('scroll'))
  height = 1300
  notifyResize()
  expect(scroller.scrollTop).toBe(300)
})

it('shows album pictures in the order they were sent, even when they share one time', () => {
  const picture = (id: string, externalMessageId: string) => ({
    ...message(id, new Date(2026, 5, 15, 10)),
    text: '',
    mediaGroupId: 'album',
    mediaType: 'image/jpeg',
    mediaUrl: `/pictures/${externalMessageId}.jpg`,
    externalMessageId,
  })
  render(list([picture('a', '100000'), picture('b', '99999'), picture('c', '100001')]))

  const pictures = screen.getAllByRole('button', { name: 'Rasmni ochish' })
  expect(pictures.map((tile) => tile.querySelector('img')!.src.match(/\d+(?=\.jpg)/)![0])).toEqual([
    '99999',
    '100000',
    '100001',
  ])
})
