import { describe, expect, it } from 'vitest'

import { buildColumnOrderUpdates } from '@/components/tasks/components/TaskColumns'

describe('buildColumnOrderUpdates', () => {
  it('returns ascending dueAt values that preserve reordered task order', () => {
    const updates = buildColumnOrderUpdates('today', [
      {
        id: 'task-3',
        type: 'call',
        title: 'Third',
        dueAt: '2026-03-09T10:00:00.000Z',
        isDone: false,
      },
      {
        id: 'task-1',
        type: 'call',
        title: 'First',
        dueAt: '2026-03-09T11:00:00.000Z',
        isDone: false,
      },
      {
        id: 'task-2',
        type: 'call',
        title: 'Second',
        dueAt: '2026-03-09T12:00:00.000Z',
        isDone: false,
      },
    ])

    expect(updates.map((update) => update.id)).toEqual(['task-3', 'task-1', 'task-2'])
    expect(new Date(updates[0].dueAt).getTime()).toBeLessThan(new Date(updates[1].dueAt).getTime())
    expect(new Date(updates[1].dueAt).getTime()).toBeLessThan(new Date(updates[2].dueAt).getTime())
  })
})
