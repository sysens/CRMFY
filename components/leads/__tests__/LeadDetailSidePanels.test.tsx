import type { ComponentProps } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { LeadDetailSidePanels } from '../LeadDetailSidePanels'

type Props = ComponentProps<typeof LeadDetailSidePanels>

const renderPanels = (
  props: Pick<Props, 'canAddNote' | 'canAddTask' | 'canAssignTask'> & Partial<Props>
) =>
  render(
    <LeadDetailSidePanels
      canCompleteTask={() => false}
      mentionMember={null}
      newNote=""
      newTask=""
      notes={[]}
      taskDueAt="2027-01-15T23:59"
      taskOwner={null}
      tasks={[]}
      onAddNote={vi.fn()}
      onAddTask={vi.fn()}
      onMentionMemberChange={vi.fn()}
      onNewNoteChange={vi.fn()}
      onNewTaskChange={vi.fn()}
      onTaskDueAtChange={vi.fn()}
      onTaskOwnerChange={vi.fn()}
      onToggleTask={vi.fn()}
      {...props}
    />
  )

describe('LeadDetailSidePanels', () => {
  afterEach(cleanup)

  it("boshqaga vazifa bera olmaydigan rolga mas'ul tanlashni ko'rsatmaydi", () => {
    renderPanels({ canAddNote: true, canAddTask: true, canAssignTask: false })
    expect(screen.getByLabelText("Vazifa qo'shish")).toBeTruthy()
    expect(screen.queryByPlaceholderText("Mas'ul xodimni tanlang")).toBeNull()

    cleanup()
    renderPanels({ canAddNote: true, canAddTask: true, canAssignTask: true })
    expect(screen.getByPlaceholderText("Mas'ul xodimni tanlang")).toBeTruthy()
  })

  it("faqat ruxsat berilgan va saqlangan vazifani bajarilgan qilish yoki qaytarish mumkin", async () => {
    const task = (id: string, extra = {}) => ({ id, title: id, dueAt: '2027-01-15T10:00:00.000Z', isDone: false, ...extra })
    const onToggleTask = vi.fn(async () => {})
    renderPanels({
      canAddNote: false,
      canAddTask: false,
      canAssignTask: false,
      canCompleteTask: (item) => item.id !== 'birovniki',
      onToggleTask,
      tasks: [task('ochiq'), task('tugagan', { isDone: true }), task('birovniki'), task('yuborilmoqda', { status: 'pending' })],
    })

    expect(screen.getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual([
      'Bajarildi deb belgilash',
      'Bajarilmagan deb belgilash',
    ])
    await act(async () => void fireEvent.click(screen.getByLabelText('Bajarildi deb belgilash')))
    expect(onToggleTask).toHaveBeenCalledWith(expect.objectContaining({ id: 'ochiq' }))
  })

  it("muddati bo'sh yoki yili chala vazifani qo'shib bo'lmaydi", () => {
    const rights = { canAddNote: false, canAddTask: true, canAssignTask: false, newTask: "Qo'ng'iroq" }
    const addButton = () => screen.getByLabelText<HTMLButtonElement>("Vazifa qo'shish")
    renderPanels(rights)
    expect(screen.getByLabelText<HTMLInputElement>('Muddati').value).toBe('2027-01-15T23:59')
    expect(addButton().disabled).toBe(false)

    for (const taskDueAt of ['', '0027-01-15T10:00']) {
      cleanup()
      renderPanels({ ...rights, taskDueAt })
      expect(addButton().disabled).toBe(true)
    }
  })

  it("huquqi yo'q rolga faqat ro'yxatlarni ko'rsatadi", () => {
    renderPanels({ canAddNote: false, canAddTask: false, canAssignTask: false })
    expect(screen.getByText("Hozircha eslatma yo'q.")).toBeTruthy()
    expect(screen.getByText("Hozircha vazifa yo'q.")).toBeTruthy()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })
})
