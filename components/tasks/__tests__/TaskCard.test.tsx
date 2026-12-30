import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'

import { TaskCard } from '../TaskCard'

afterEach(cleanup)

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
