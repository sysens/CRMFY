import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  bulk: vi.fn(),
  toast: { error: vi.fn(), success: vi.fn() },
}))

vi.mock('sonner', () => ({ toast: mocks.toast }))
vi.mock('@/lib/utils/fetchWithCsrfTimeout', () => ({ fetchWithCsrfTimeout: mocks.bulk }))
vi.mock('@/lib/utils/logger', () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }))

import { TaskDoneList } from '../components/TaskDoneList'
import { useBulkActions } from '../hooks/useBulkActions'
import { useTaskActions } from '../hooks/useTaskActions'
import { useDoneTasks } from '../hooks/useDoneTasks'
import { useTaskColumns } from '../hooks/useTaskColumns'
import { useTaskCustomStages } from '../hooks/useTaskCustomStages'
import type { CustomTaskStage, Task, TaskColumn, TaskView } from '../types'

const makeTask = (id: string, dueAt = new Date().toISOString()): Task => ({ id, type: 'call', title: id, dueAt, isDone: false })
const makeTasks = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => makeTask(`${prefix}${i}`))
const NO_STAGES: CustomTaskStage[] = []

/** Javob beruvchi funksiya so'rovning query qismi bo'yicha tanlanadi */
function stubApi(handler: (params: URLSearchParams, signal: AbortSignal) => Response | Promise<Response>) {
  const api = vi.fn(async (url: string, init: RequestInit) =>
    handler(new URL(url, 'http://localhost').searchParams, init.signal as AbortSignal)
  )
  vi.stubGlobal('fetch', api)
  return api
}

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('useTaskColumns', () => {
  const setup = (view: TaskView, customStages = NO_STAGES) =>
    renderHook((props: { view: TaskView }) => useTaskColumns({ ...props, tzOffsetMinutes: new Date().getTimezoneOffset(), customStages }), {
      initialProps: { view },
    })
  const find = (columns: TaskColumn[], id: string) => columns.find((column) => column.id === id)

  it("200 tadan ortiq vazifalarning keyingi sahifasini yuklaydi", async () => {
    const api = stubApi((params) =>
      params.get('preset') === 'all_buckets'
        ? Response.json({ buckets: { today: makeTasks('a', 200) }, totals: { today: 203 } })
        : Response.json({ tasks: makeTasks('b', 3), hasMore: false })
    )
    const { result } = setup('day')
    await waitFor(() => expect(find(result.current.columns, 'today')?.unloadedCount).toBe(3))

    await act(() => result.current.loadMoreTasks('today'))

    const params = new URL(api.mock.calls[1][0], 'http://localhost').searchParams
    expect(Object.fromEntries(params)).toMatchObject({ preset: 'today', done: 'false', offset: '200' })
    expect(find(result.current.columns, 'today')?.tasks).toHaveLength(203)
    expect(find(result.current.columns, 'today')?.unloadedCount).toBeUndefined()
  })

  it("haftalik ko'rinish barcha sahifalarni yuklaydi", async () => {
    stubApi((params) =>
      params.get('offset') === '0'
        ? Response.json({ tasks: makeTasks('a', 500), hasMore: true })
        : Response.json({ tasks: makeTasks('b', 20), hasMore: false })
    )
    const { result } = setup('week')
    await waitFor(() => expect(result.current.columns[0].tasks).toHaveLength(520))
    expect(result.current.truncated).toBe(false)
  })

  it("custom bosqich so'rovi xato bersa ustun va vazifasi qoladi, xato ko'rsatiladi", async () => {
    const now = new Date()
    const date = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-')
    const stages: CustomTaskStage[] = [{ id: `date-${date}`, title: 'Imtihon', date }]
    stubApi((params) =>
      params.get('preset')
        ? Response.json({ buckets: { today: [makeTask('t1')] }, totals: { today: 1 } })
        : Response.json({ error: 'Server xatosi' }, { status: 500 })
    )
    const { result } = setup('day', stages)

    await waitFor(() => expect(result.current.error).toBe('Server xatosi'))
    expect(find(result.current.columns, `date-${date}`)).toMatchObject({ title: 'IMTIHON', tasks: [{ id: 't1' }] })
    expect(find(result.current.columns, 'today')?.tasks).toEqual([])
  })

  it("eskirgan so'rov bekor qilinadi va xatosi yangi ko'rinishda chiqmaydi", async () => {
    let staleSignal: AbortSignal | undefined
    stubApi((params, signal) => {
      if (params.get('preset') !== 'all_buckets') return Response.json({ tasks: [], hasMore: false })
      staleSignal = signal
      return new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
      })
    })
    const { result, rerender } = setup('day')
    await waitFor(() => expect(staleSignal).toBeDefined())

    rerender({ view: 'week' })
    await waitFor(() => expect(result.current.columns).toHaveLength(7))
    expect(staleSignal?.aborted).toBe(true)
    expect(result.current.error).toBeNull()
  })

  it("amal tugaguncha ko'rinish almashsa ham joriy ko'rinish yuklanadi", async () => {
    stubApi((params) =>
      Response.json(params.get('preset') ? { buckets: {}, totals: {} } : { tasks: [], hasMore: false })
    )
    const { result, rerender } = setup('day')
    await waitFor(() => expect(result.current.firstLoading).toBe(false))
    const loadAfterAction = result.current.loadColumns

    rerender({ view: 'week' })
    await act(() => loadAfterAction())

    expect(result.current.columns).toHaveLength(7)
    expect(result.current.firstLoading).toBe(false)
  })
})

describe('useTaskCustomStages', () => {
  it("chala yozilgan yil (0026) qabul qilinmaydi va oyna yopilmasligi uchun false qaytadi", () => {
    const { result } = renderHook(() => useTaskCustomStages())

    act(() => expect(result.current.addCustomStage({ title: 'Yakun', date: '0026-01-05' })).toBe(false))
    expect(result.current.customStages).toEqual([])
    act(() => expect(result.current.addCustomStage({ title: 'Yakun', date: '2027-01-05' })).toBe(true))
    expect(result.current.customStages).toEqual([{ id: 'date-2027-01-05', title: 'Yakun', date: '2027-01-05' }])
    act(() => result.current.removeCustomStage('date-2027-01-05'))
  })
})

describe('useBulkActions', () => {
  it("taxtadan ketgan vazifani tanlovdan chiqaradi va server o'zgartirgan sonni ko'rsatadi", async () => {
    const board = (...ids: string[]): TaskColumn[] => [
      { id: 'today', title: '', accentColor: '', headerTextColor: '', tasks: ids.map((id) => makeTask(id)) },
    ]
    mocks.bulk.mockResolvedValue(Response.json({ count: 1 }))
    const { result, rerender } = renderHook(
      ({ columns }) => useBulkActions({ loadColumns: vi.fn(async () => {}), columns, setColumns: vi.fn() }),
      { initialProps: { columns: board('a', 'b', 'c') } }
    )
    act(() => ['a', 'b', 'c'].forEach(result.current.toggleTaskSelection))

    rerender({ columns: board('b', 'c') })
    expect(result.current.selectedTaskIds).toEqual(['b', 'c'])

    await act(() => result.current.handleBulkComplete())
    expect(JSON.parse(mocks.bulk.mock.calls[0][1].body)).toEqual({ ids: ['b', 'c'], done: true })
    expect(mocks.toast.success).toHaveBeenCalledWith('1 ta vazifa bajarildi')
  })
})

describe('useTaskActions', () => {
  it("amal rad etilsa server aytgan sababni ko'rsatadi", async () => {
    const { result } = renderHook(() => useTaskActions({ loadColumns: vi.fn(async () => {}), showDone: false }))

    mocks.bulk.mockResolvedValueOnce(Response.json({ error: "Vazifani o'chirish huquqi yo'q" }, { status: 403 }))
    await expect(result.current.handleDelete(makeTask('t1'))).resolves.toBe(false)
    expect(mocks.toast.error).toHaveBeenLastCalledWith("Vazifani o'chirish huquqi yo'q")

    mocks.bulk.mockResolvedValueOnce(new Response('', { status: 500 }))
    await result.current.handleCompleteToggle(makeTask('t1'), true)
    expect(mocks.toast.error).toHaveBeenLastCalledWith('Vazifani yangilashda xatolik yuz berdi.')
  })
})

describe('bajarilgan vazifalar', () => {
  it("qatorlar jadval oqimida turadi, ko'rinmaydiganlar o'rnini bo'sh qator egallaydi", () => {
    // jsdom o'lchamlarni hisoblamaydi: ro'yxat balandligi 400 px, qator 50 px
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.tagName === 'TR' ? 50 : 400
    })
    const viewport = vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(400)
    const { container } = render(
      <TaskDoneList tasks={makeTasks('t', 100)} loading={false} onCompleteToggle={vi.fn()} onDelete={vi.fn()} canDelete={() => true} canEdit={(task) => task.id !== 't0'} />
    )
    const rows = [...container.querySelectorAll<HTMLElement>('tbody tr[data-index]')]
    expect(rows.length).toBeGreaterThan(5)
    expect(rows.length).toBeLessThan(100)
    expect(rows.some((row) => row.style.position || row.classList.contains('absolute'))).toBe(false)
    expect(rows[0].children).toHaveLength(container.querySelectorAll('thead th').length)
    // Tahrirlab bo'lmaydigan vazifada "Qaytarish" yo'q
    expect(rows.map((row) => row.textContent?.includes('Qaytarish')).indexOf(true)).toBe(1)
    expect(container.querySelector<HTMLElement>('tbody tr[aria-hidden] td')?.style.height).toMatch(/^\d{4}px$/)
    height.mockRestore()
    viewport.mockRestore()
  })

  it("qidiruv faqat yuklangan vazifalar ichida ishlashi aytiladi", () => {
    render(
      <TaskDoneList tasks={[]} filtered hasMore onLoadMore={vi.fn()} loading={false} onCompleteToggle={vi.fn()} onDelete={vi.fn()} canDelete={() => true} canEdit={() => true} />
    )
    expect(screen.getByRole('status').textContent).toContain('faqat yuklanganlar ichida')
    expect(screen.queryByText("Bajarilgan vazifalar yo'q")).toBeNull()
  })

  it("yuklash xatosi bo'sh ro'yxat sifatida ko'rsatilmaydi", async () => {
    function DoneList() {
      const { doneTasks, loadingDone, doneError, loadDoneTasks } = useDoneTasks(0)
      return (
        <>
          <button onClick={() => void loadDoneTasks()}>Ochish</button>
          <TaskDoneList
            tasks={doneTasks}
            loading={loadingDone}
            error={doneError}
            onRetry={() => void loadDoneTasks()}
            onCompleteToggle={vi.fn()}
            onDelete={vi.fn()}
            canDelete={() => true}
            canEdit={() => true}
          />
        </>
      )
    }
    let response = () => Response.json({ error: 'Server xatosi' }, { status: 500 })
    stubApi(() => response())
    render(<DoneList />)
    act(() => screen.getByText('Ochish').click())

    expect((await screen.findByRole('alert')).textContent).toContain('Server xatosi')
    expect(screen.queryByText("Bajarilgan vazifalar yo'q")).toBeNull()

    response = () => Response.json({ tasks: [], hasMore: false })
    act(() => screen.getByRole('button', { name: 'Qayta urinish' }).click())
    expect(await screen.findByText("Bajarilgan vazifalar yo'q")).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
