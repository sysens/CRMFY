import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { TaskCard } from '../TaskCard'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it("bugungi vazifa vaqti o'tishi bilan kechikkan ko'rinadi, bajarilgani emas", () => {
  vi.useFakeTimers({ now: new Date(2026, 11, 31, 19, 17), toFake: ['Date'] })
  const at = (hour: number, minute: number) => new Date(2026, 11, 31, hour, minute).toISOString()
  const { rerender } = render(<TaskCard task={{ id: 't1', type: 'call', dueAt: at(23, 59), isDone: false }} />)
  expect(screen.queryByText(/Kechikkan/)).toBeNull()

  rerender(<TaskCard task={{ id: 't1', type: 'call', dueAt: at(19, 6), isDone: false }} />)
  expect(screen.getByText(/^Kechikkan, /)).toBeTruthy()

  rerender(<TaskCard task={{ id: 't1', type: 'call', dueAt: at(19, 6), isDone: true }} />)
  expect(screen.queryByText(/Kechikkan/)).toBeNull()
})

it("uzun bitim nomi yorliqda boshidan ko'rinadi (flex elementda \"...\" ishlamaydi)", () => {
  render(
    <TaskCard
      task={{ id: 't1', type: 'call', dueAt: '2027-01-15T09:00:00.000Z', isDone: false, deal: { id: 'd1', title: 'Juda uzun bitim nomi' } }}
    />
  )
  const classes = screen.getByText('Juda uzun bitim nomi').classList
  expect(classes.contains('truncate')).toBe(true)
  expect(classes.contains('inline-flex')).toBe(false)
})
