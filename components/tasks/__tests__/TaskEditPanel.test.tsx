import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { buildTaskUpdateDiff, TaskEditPanel, type TaskFormState } from '../TaskEditPanel'
import type { Task } from '../types'

const local = (value: string) => new Date(value).toISOString()

const task: Task = {
  id: 'task-1',
  type: 'call',
  title: 'Eski nom',
  dueAt: local('2027-01-15T10:00'),
  reminderAt: local('2027-01-15T09:30'),
  isDone: false,
  owner: { id: 'user-1', name: 'Ali' },
}

const form = (changes: Partial<TaskFormState> = {}): TaskFormState => ({
  type: 'call',
  title: 'Eski nom',
  description: '',
  contact: null,
  deal: null,
  owner: { id: 'user-1', name: 'Ali' },
  assignees: [],
  dueDate: '2027-01-15',
  dueTime: '10:00',
  reminderDate: '2027-01-15',
  reminderTime: '09:30',
  ...changes,
})

describe('buildTaskUpdateDiff', () => {
  it("muddatdan keyingi yangi eslatmani va noto'g'ri yilni rad etadi", () => {
    expect(buildTaskUpdateDiff(task, form({ reminderTime: '10:00' }))).toEqual({
      error: "Eslatma vaqti vazifa muddatidan oldin bo'lishi kerak",
    })
    expect(buildTaskUpdateDiff(task, form({ dueDate: '0027-01-15' }))).toEqual({ error: "Muddat noto'g'ri" })
    expect(buildTaskUpdateDiff(task, form({ reminderDate: '0027-01-15' }))).toEqual({ error: "Eslatma vaqti noto'g'ri" })
  })

  it("chala vaqt indamay tashlab yuborilmaydi, eslatmani butunlay tozalash mumkin", () => {
    expect(buildTaskUpdateDiff(task, form({ dueTime: '' }))).toEqual({ error: 'Muddat vaqtini kiriting' })
    expect(buildTaskUpdateDiff(task, form({ reminderDate: '' }))).toEqual({ error: 'Eslatma sanasini kiriting' })
    expect(buildTaskUpdateDiff(task, form({ reminderTime: '' }))).toEqual({ error: 'Eslatma vaqtini kiriting' })
    expect(buildTaskUpdateDiff(task, form({ reminderDate: '', reminderTime: '' }))).toEqual({ reminderAt: null })
  })

  it("faqat muddat o'zgarsa eslatma yuborilmaydi — uni server suradi", () => {
    expect(buildTaskUpdateDiff(task, form({ dueDate: '2027-01-14' }))).toEqual({ dueAt: local('2027-01-14T10:00') })
  })

  it("soniyasi bor muddat va eslatmaga tegilmasa ular yuborilmaydi va saqlashni to'xtatmaydi", () => {
    // Robot yaratgan vazifa: muddat "hozir + N daqiqa", eslatma esa aynan muddat vaqtida
    const robotTask: Task = { ...task, dueAt: local('2027-01-15T10:00:37.482'), reminderAt: local('2027-01-15T10:00:37.482') }

    expect(buildTaskUpdateDiff(robotTask, form({ title: 'Yangi nom', reminderTime: '10:00' }))).toEqual({ title: 'Yangi nom' })
  })
})

describe('TaskEditPanel', () => {
  let respond: (response: Response) => void
  const loadTask = vi.fn(() => new Promise<Response>((resolve) => { respond = resolve }))

  beforeEach(() => {
    loadTask.mockClear()
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.startsWith('/api/tasks/') ? loadTask() : Response.json({}))))
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("yuklanayotganda yozib bo'lmaydi, vazifaning yangi obyekti yozilgan matnni o'chirmaydi", async () => {
    const panel = (value: Task) => <TaskEditPanel task={value} onCancel={vi.fn()} onUpdate={vi.fn()} />
    const { rerender } = render(panel(task))
    const title = screen.getByPlaceholderText<HTMLInputElement>('Vazifa nomi')
    expect(title.matches(':disabled')).toBe(true)

    respond(Response.json({ task }))
    await waitFor(() => expect(title.matches(':disabled')).toBe(false))
    fireEvent.change(title, { target: { value: 'Yangi nom' } })

    rerender(panel({ ...task }))
    expect(title.value).toBe('Yangi nom')
    expect(loadTask).toHaveBeenCalledOnce()
    // tasks:edit_all huquqi yo'q: mas'ulni almashtirib bo'lmaydi
    expect(screen.getByDisplayValue('Ali').matches(':disabled')).toBe(true)
  })
})
