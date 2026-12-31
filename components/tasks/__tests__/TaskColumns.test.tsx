import { useState } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { CollisionDetection, DndContextProps, DragEndEvent, DragStartEvent } from '@dnd-kit/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  dragStart: vi.fn(),
  dnd: { current: null as DndContextProps | null },
  toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() },
}))

vi.mock('sonner', () => ({ toast: mocks.toast }))

vi.mock('@dnd-kit/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@dnd-kit/core')>()
  return {
    ...actual,
    DndContext: (props: DndContextProps) => {
      mocks.dnd.current = props
      const onDragStart = (event: DragStartEvent) => {
        mocks.dragStart(event.active.id)
        props.onDragStart?.(event)
      }
      return <actual.DndContext {...props} onDragStart={onDragStart} />
    },
  }
})
vi.mock('@/lib/client/fetch-with-csrf', () => ({ fetchWithCsrf: mocks.request }))

import { workflowColumnSortableId } from '@/components/kanban/SortableWorkflowKanbanColumn'
import { TaskColumns } from '../components/TaskColumns'
import type { Task, TaskColumn } from '../types'
import { applyColumnPrefs } from '../utils/columnPrefs'

const makeTask = (id: string): Task => ({
  id,
  type: 'call',
  title: `Vazifa ${id}`,
  dueAt: new Date().toISOString(),
  isDone: false,
})

const column = (id: TaskColumn['id'], tasks: Task[]): TaskColumn => ({
  id,
  title: `ustun ${id}`,
  accentColor: '',
  headerTextColor: '',
  tasks,
})

const onCompleteToggle = vi.fn()
const onRenameCustomStage = vi.fn()
const onLoadMore = vi.fn()

function Board({ hiddenIds = [], layoutEditable = true }: { hiddenIds?: string[]; layoutEditable?: boolean }) {
  const [columns, setColumns] = useState([
    column('today', [makeTask('t1'), makeTask('t2'), makeTask('t3')]),
    { ...column('later', []), unloadedCount: 3 },
    column('date-2027-01-15', []),
  ])
  const visibleColumns = columns.map((col) => ({ ...col, tasks: col.tasks.filter((task) => !hiddenIds.includes(task.id)) }))
  return (
    <TaskColumns
      columns={hiddenIds.length > 0 ? visibleColumns : columns}
      allColumns={columns}
      layoutEditable={layoutEditable}
      onRenameCustomStage={onRenameCustomStage}
      loadingMoreColumnId={null}
      onLoadMore={onLoadMore}
      setColumns={setColumns}
      tasksById={new Map(columns.flatMap((col) => col.tasks).map((task) => [task.id, task]))}
      findColumnId={(id) => columns.find((col) => col.id === id || col.tasks.some((task) => task.id === id))?.id}
      onCompleteToggle={onCompleteToggle}
      onDelete={vi.fn()}
      canDelete={() => true}
      canEdit={() => true}
      onUpdate={vi.fn()}
      selectedTaskIds={[]}
      onSelectToggle={vi.fn()}
      highlightId={null}
      onLoadColumns={vi.fn(async () => {})}
    />
  )
}

async function dragByMouse(target: Element) {
  await act(async () => void fireEvent.mouseDown(target, { button: 0, clientX: 0 }))
  await act(async () => void fireEvent.mouseMove(document, { clientX: 40 }))
  await act(async () => void fireEvent.mouseUp(document, { clientX: 40 }))
}

async function drop(activeId: string, overId: string) {
  await act(async () => {
    await mocks.dnd.current?.onDragEnd?.({ active: { id: activeId }, over: { id: overId } } as unknown as DragEndEvent)
  })
}

const requestBody = (index: number) => JSON.parse(mocks.request.mock.calls[index][1].body)

describe('TaskColumns', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Node 25+ o'zining localStorage'i jsdom'nikini yopib qo'yadi
    const storage = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => void storage.set(key, value),
    })
    mocks.request.mockReset().mockImplementation(async () => Response.json({}))
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ task: makeTask('t1') })))
    render(<Board />)
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("karta ichidagi maydon va tugmalarda Space/Enter hamda sichqoncha sudrashni boshlamaydi", async () => {
    fireEvent.click(screen.getAllByRole('button', { name: 'Vazifani tahrirlash' })[0])
    const titleInput = await screen.findByPlaceholderText('Vazifa nomi')

    // fireEvent false qaytarsa — preventDefault chaqirilgan
    expect(fireEvent.keyDown(titleInput, { code: 'Space', key: ' ' })).toBe(true)
    expect(fireEvent.keyDown(screen.getAllByRole('button', { name: 'Bajarildi' })[0], { code: 'Enter', key: 'Enter' })).toBe(true)
    await dragByMouse(titleInput)
    expect(mocks.dragStart).not.toHaveBeenCalled()
  })

  it('kartaning o\'zida klaviatura va sichqoncha bilan sudrash ishlaydi', async () => {
    const card = screen.getByText('Vazifa t2').closest<HTMLElement>('[aria-roledescription="sortable"]')!

    await dragByMouse(screen.getByText('Vazifa t2'))
    expect(mocks.dragStart).toHaveBeenCalledWith('t2')

    mocks.dragStart.mockClear()
    await act(async () => void fireEvent.keyDown(card, { code: 'Space', key: ' ' }))
    expect(mocks.dragStart).toHaveBeenCalledWith('t2')
  })

  it("barmoq surilsa ustun aylanadi, bosib turilsa karta ko'tariladi", async () => {
    const card = screen.getByText('Vazifa t2')
    const touch = (clientY: number) => ({ touches: [{ clientX: 0, clientY }] })
    const hold = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 300)))
    expect(card.closest<HTMLElement>('[aria-roledescription="sortable"]')?.style.touchAction).toBe('manipulation')

    fireEvent.touchStart(card, touch(0))
    fireEvent.touchMove(card, touch(40))
    await hold()
    expect(mocks.dragStart).not.toHaveBeenCalled()

    fireEvent.touchStart(card, touch(0))
    await hold()
    expect(mocks.dragStart).toHaveBeenCalledWith('t2')
    await act(async () => void fireEvent.touchEnd(card))
    // dnd-kit sudrashdan keyin yana 50 ms davomida click'larni to'xtatib turadi
    await hold()
  })

  it("yuklanmagan vazifalar soni va keyingi sahifa tugmasi ko'rinadi", () => {
    expect(screen.getByText(/Yana 3 ta vazifa yuklanmagan/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: "Ko'proq yuklash" }))
    expect(onLoadMore).toHaveBeenCalledWith('later')
  })

  it("karta ko'rsatkich turgan ustunga tushadi, qo'shni ustundagi yaqinroq kartaga emas", () => {
    const box = (left: number, top: number, width: number, height: number) => ({
      left, top, width, height, right: left + width, bottom: top + height,
    })
    // today — uchta kartali ustun, later — yig'ilgan (tor) ustun
    const rects = new Map([
      [workflowColumnSortableId('today'), box(0, 0, 320, 700)],
      ['today', box(12, 74, 296, 640)],
      ['t1', box(20, 74, 280, 200)],
      ['t2', box(20, 286, 280, 200)],
      ['t3', box(20, 498, 280, 200)],
      [workflowColumnSortableId('later'), box(336, 0, 48, 700)],
    ])
    const overId = (x: number, y: number, activeId = 't1', collisionRect = box(x - 140, y - 100, 280, 200)) =>
      mocks.dnd.current?.collisionDetection?.({
        active: { id: activeId },
        collisionRect,
        droppableRects: rects,
        droppableContainers: [...rects.keys()].map((id) => ({ id })),
        pointerCoordinates: { x, y },
      } as unknown as Parameters<CollisionDetection>[0])[0]?.id

    expect(overId(360, 400)).toBe(workflowColumnSortableId('later'))
    expect(overId(160, 590)).toBe('t3')
    // Ustunlar orasidagi bo'shliqda eng yaqin nishon tanlanadi
    expect(overId(328, 390)).toBe('t2')
    // Ustun sudralganda nishon — ustunning o'zi, ichidagi tana yoki karta emas
    expect(overId(160, 590, workflowColumnSortableId('later'), box(12, 74, 296, 640))).toBe(workflowColumnSortableId('today'))
  })

  it("bo'sh yoki yig'ilgan ustunning o'ramiga tashlangan karta shu ustunga o'tadi", async () => {
    await drop('t1', workflowColumnSortableId('later'))

    const nextDueAt = new Date(requestBody(0).dueAt)
    const expected = new Date()
    expected.setDate(expected.getDate() + 8)
    expect(mocks.request.mock.calls[0][0]).toBe('/api/tasks/t1')
    expect(nextDueAt.toDateString()).toBe(expected.toDateString())
    expect(requestBody(1).ids).toEqual(['t1'])
  })

  it("o'z ustunining bo'sh joyiga tashlangan karta oxiriga o'tadi", async () => {
    await drop('t1', workflowColumnSortableId('today'))

    expect(mocks.request).toHaveBeenCalledOnce()
    expect(requestBody(0)).toMatchObject({ ids: ['t2', 't3', 't1'], reorder: true })
    expect(mocks.toast.error).not.toHaveBeenCalled()
    expect(mocks.toast.info).not.toHaveBeenCalled()
  })

  it("filtr yoqilganda ham tartib yashirilgan vazifalar bilan birga saqlanadi", async () => {
    cleanup()
    render(<Board hiddenIds={['t2']} />)
    expect(screen.queryByText('Vazifa t2')).toBeNull()

    await drop('t1', 't3')
    expect(requestBody(0).ids).toEqual(['t2', 't3', 't1'])
  })

  it("saqlanmagan ko'chirish sababi ko'rsatiladi, qisman saqlangani alohida aytiladi", async () => {
    mocks.request.mockImplementation(async () => Response.json({ error: "Ruxsat yo'q" }, { status: 403 }))
    await drop('t1', 't3')
    expect(mocks.toast.error).toHaveBeenLastCalledWith("Ruxsat yo'q")

    await drop('t1', 'later')
    expect(mocks.toast.error).toHaveBeenLastCalledWith("Vazifani ko'chirishda xatolik", { description: "Ruxsat yo'q" })

    // Sana saqlandi, tartib esa yo'q
    mocks.request.mockImplementation(async (url: string) =>
      url === '/api/tasks/bulk' ? Response.json({ error: 'Server xatosi' }, { status: 500 }) : Response.json({})
    )
    await drop('t2', 'later')
    expect(mocks.toast.error).toHaveBeenLastCalledWith("Vazifa ko'chirildi, lekin ustundagi tartibi saqlanmadi", {
      description: 'Server xatosi',
    })
  })

  it("server tartibning bir qismini saqlasa foydalanuvchiga aytiladi", async () => {
    mocks.request.mockImplementation(async () => Response.json({ count: 1 }))
    await drop('t1', 't3')
    expect(mocks.toast.info).toHaveBeenCalledWith(expect.stringContaining('2 ta vazifaning tartibi saqlanmadi'))
  })

  it("ustun nomi, rangi va tartibi qayta yuklangandan keyin ham saqlanadi", async () => {
    const freshColumns = () => [column('today', []), column('later', []), column('date-2027-01-15', [])]
    fireEvent.click(screen.getByRole('button', { name: /ustun today/ }))
    fireEvent.change(await screen.findByDisplayValue('ustun today'), { target: { value: 'Bugun' } })
    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
    // Rang tanlanmadi: faqat nom o'zgaradi
    expect(applyColumnPrefs(freshColumns()).map(({ title, accentColor }) => [title, accentColor])[0]).toEqual(['Bugun', ''])

    fireEvent.click(screen.getByRole('button', { name: /^Bugun/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Rang #3B82F6' }))
    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
    await drop(workflowColumnSortableId('later'), workflowColumnSortableId('today'))

    expect(applyColumnPrefs(freshColumns()).map(({ id, title }) => [id, title])).toEqual([
      ['later', 'ustun later'],
      ['today', 'Bugun'],
      ['date-2027-01-15', 'ustun date-2027-01-15'],
    ])
    expect(applyColumnPrefs(freshColumns())[1].accentColor).toBe('#3B82F6')
    expect(onRenameCustomStage).not.toHaveBeenCalled()

    // Custom bosqich nomi bosqichlar ro'yxatida saqlanadi
    fireEvent.click(screen.getByRole('button', { name: /ustun date-2027-01-15/ }))
    fireEvent.change(await screen.findByDisplayValue('ustun date-2027-01-15'), { target: { value: 'Imtihon' } })
    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
    expect(onRenameCustomStage).toHaveBeenCalledWith({ title: 'Imtihon', date: '2027-01-15' })
  })

  it("hafta va oy ko'rinishida ustunni tahrirlash taklif qilinmaydi", () => {
    cleanup()
    render(<Board layoutEditable={false} />)
    fireEvent.click(screen.getByText('ustun today'))
    expect(screen.queryByDisplayValue('ustun today')).toBeNull()
  })
})
