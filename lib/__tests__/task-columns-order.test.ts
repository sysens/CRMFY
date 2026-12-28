import { describe, expect, it } from 'vitest'

import { buildColumnSortOrderIds, computeMovedTaskDueAt } from '@/components/tasks/components/TaskColumns'
import type { Task } from '@/components/tasks/types'

function makeTask(id: string, dueAt: string): Task {
  return { id, type: 'call', title: id, dueAt, isDone: false }
}

describe('task column ordering', () => {
  it('keeps the reordered sequence as sortOrder ids without touching due dates', () => {
    const tasks = [
      makeTask('task-3', '2026-03-09T10:00:00.000Z'),
      makeTask('task-1', '2026-03-09T11:00:00.000Z'),
      makeTask('task-2', '2026-03-09T12:00:00.000Z'),
    ]

    expect(buildColumnSortOrderIds(tasks)).toEqual(['task-3', 'task-1', 'task-2'])
    // Asl dueAt qiymatlari o'zgarmaydi
    expect(tasks.map((task) => task.dueAt)).toEqual([
      '2026-03-09T10:00:00.000Z',
      '2026-03-09T11:00:00.000Z',
      '2026-03-09T12:00:00.000Z',
    ])
  })

  it('moves only the date of the dragged task and preserves its local time', () => {
    const original = new Date(2026, 2, 9, 14, 35, 0, 0)
    const task = makeTask('task-1', original.toISOString())

    const next = computeMovedTaskDueAt('date-2026-03-15', task)

    expect(next).not.toBeNull()
    const moved = new Date(next as string)
    expect(moved.getFullYear()).toBe(2026)
    expect(moved.getMonth()).toBe(2)
    expect(moved.getDate()).toBe(15)
    expect(moved.getHours()).toBe(14)
    expect(moved.getMinutes()).toBe(35)
  })
})
