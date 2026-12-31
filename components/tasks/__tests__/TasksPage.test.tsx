import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  search: '',
  permissions: {} as Record<string, boolean>,
  notifications: [] as { key: string; type: string }[],
}))

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(state.search),
  useRouter: () => ({ push: vi.fn(), replace: (url: string) => { state.search = url.split('?')[1] ?? '' } }),
}))
vi.mock('@/components/realtime-provider', () => ({ useRealtime: () => ({ notifications: state.notifications }) }))
vi.mock('@/lib/utils/logger', () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }))

import { TasksPage } from '../TasksPage'

const makeTask = (id: string) => ({ id, type: 'call', title: `Vazifa ${id}`, dueAt: new Date().toISOString(), isDone: false })

const page = () => (
  <SWRConfig value={{ provider: () => new Map(), focusThrottleInterval: 0 }}>
    <TasksPage />
  </SWRConfig>
)
const renderPage = () => render(page())

/** Berilgan so'rovga o'zgacha javob beradi, qolganlari odatdagidek */
function answer(match: (url: string, init?: RequestInit) => boolean, respond: () => Response | Promise<Response>) {
  const base = fetch as unknown as (url: string, init?: RequestInit) => Promise<Response>
  const mock = vi.fn(async (url: string, init?: RequestInit) => (match(url, init) ? respond() : base(url, init)))
  vi.stubGlobal('fetch', mock)
  return mock
}

beforeEach(() => {
  state.search = ''
  state.permissions = { create: true }
  state.notifications = []
  Element.prototype.scrollIntoView = vi.fn()
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() })
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/me/permissions') return Response.json({ permissions: { tasks: state.permissions } })
    const params = new URL(url, 'http://localhost').searchParams
    if (params.get('done') === 'true') return Response.json({ error: 'Server xatosi' }, { status: 500 })
    if (params.get('preset') === 'all_buckets') {
      return Response.json({ buckets: { today: [makeTask('t1')] }, totals: { today: 2 } })
    }
    if (params.get('preset') === 'today') return Response.json({ tasks: [makeTask('t2')], hasMore: false })
    // Hafta: sahifalar tugamaydi
    if (params.get('from')) return Response.json({ tasks: [makeTask('t1')], hasMore: true })
    return Response.json({})
  }))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it("yuklanmagan vazifalarni ham sanaydi, ularni yuklaydi va chala oraliqni aytadi", async () => {
  renderPage()
  await screen.findByText('Vazifa t1')
  expect(screen.getByText('2 vazifa')).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: "Ko'proq yuklash" }))
  expect(await screen.findByText('Vazifa t2')).toBeTruthy()
  expect(screen.queryByRole('button', { name: "Ko'proq yuklash" })).toBeNull()
  expect(screen.getByText('2 vazifa')).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: "Bajarilgan vazifalarni ko'rsatish" }))
  expect((await screen.findByRole('alert')).textContent).toContain('Server xatosi')

  fireEvent.click(screen.getByText('Haftalik'))
  expect(await screen.findByText(/faqat muddati eng erta bo'lganlari ko'rsatildi/)).toBeTruthy()
})

it("o'chirish huquqi bo'lmasa kartada ham, umumiy amallarda ham tugma ko'rsatilmaydi", async () => {
  state.permissions = { view: true, edit: true }
  renderPage()
  await screen.findByText('Vazifa t1')
  await act(async () => {})
  fireEvent.click(screen.getByRole('button', { name: 'Vazifani tanlash' }))

  expect(screen.getByText('1 ta vazifa tanlandi')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Vazifani tanlash', pressed: true })).toBeTruthy()
  // "Ustunni ko'chirish" bu qidiruvga tushmasin
  expect(screen.queryByRole('button', { name: /(^|\s)o'chirish/i })).toBeNull()
})

it("yaratish huquqi bo'lmasa vazifa formasi na tugma, na klaviatura bilan ochiladi", async () => {
  state.permissions = { view: true }
  renderPage()
  await screen.findByText('Vazifa t1')
  await act(async () => {})

  expect(screen.queryByRole('button', { name: "Vazifa qo'shish" })).toBeNull()
  fireEvent.keyDown(window, { key: 'n', ctrlKey: true })
  expect(screen.queryByPlaceholderText('Nima qilinishi kerak?')).toBeNull()
})

it("bajarildi va tahrirlash faqat o'zining yoki ijrochisi bo'lgan vazifada ko'rsatiladi", async () => {
  state.permissions = { view: true, edit: true }
  answer((url) => url === '/api/me', () => Response.json({ user: { id: 'u1' } }))
  const board = [
    { ...makeTask('t1'), owner: { id: 'u2', name: 'Hamkasb' } },
    { ...makeTask('t2'), owner: { id: 'u2', name: 'Hamkasb' }, assignees: [{ id: 'u1', name: 'Men' }] },
  ]
  answer((url) => url.includes('preset=all_buckets'), () => Response.json({ buckets: { today: board }, totals: { today: 2 } }))
  renderPage()
  await screen.findByText('Vazifa t2')
  expect(await screen.findAllByRole('button', { name: 'Bajarildi' })).toHaveLength(1)
  expect(screen.getAllByRole('button', { name: 'Vazifani tahrirlash' })).toHaveLength(1)

  // Umumiy amal: ruxsatsiz vazifa ham tanlansa server hammasini rad etadi
  const [foreign, mine] = screen.getAllByRole('button', { name: 'Vazifani tanlash' })
  fireEvent.click(mine)
  expect(screen.getByRole('button', { name: '1 ta vazifani bajarilgan deb belgilash' })).toBeTruthy()
  fireEvent.click(foreign)
  expect(screen.queryByRole('button', { name: /bajarilgan deb belgilash/ })).toBeNull()
})

it("bitta vazifa tasdiqdan keyin o'chiriladi, taxta yangilanishda yo'qolmaydi", async () => {
  state.permissions = { delete: true, delete_all: true }
  let boardLoads = 0
  let releaseBoard = () => {}
  const api = answer(
    (url) => url.includes('preset=all_buckets') && ++boardLoads > 1,
    () => new Promise<Response>((resolve) => {
      releaseBoard = () => resolve(Response.json({ buckets: {}, totals: {} }))
    })
  )
  const deletes = () => api.mock.calls.filter(([, init]) => init?.method === 'DELETE').map(([url]) => url)
  renderPage()
  await screen.findByText('Vazifa t1')

  fireEvent.click(screen.getByRole('button', { name: 'Vazifani tanlash' }))
  expect(await screen.findByRole('button', { name: "1 ta vazifani o'chirish" })).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: "O'chirish" }))
  const confirm = await screen.findByRole('alertdialog')
  expect(confirm.textContent).toContain('Vazifa t1')
  expect(deletes()).toEqual([])

  fireEvent.click(within(confirm).getByRole('button', { name: "O'chirish" }))
  await waitFor(() => expect(boardLoads).toBe(2))
  expect(deletes()).toEqual(['/api/tasks/t1'])
  // Yangi ma'lumot kelguncha taxta ekranda turadi
  expect(screen.getByText('Vazifa t1')).toBeTruthy()

  await act(async () => releaseBoard())
  await waitFor(() => expect(screen.queryByText('Vazifa t1')).toBeNull())
})

it("havoladagi vazifa taxtada bo'lmasa alohida ko'rsatiladi, topilmasa sababi aytiladi", async () => {
  state.search = 'id=done-1'
  answer((url) => url === '/api/tasks/done-1', () => Response.json({ task: { ...makeTask('done-1'), isDone: true } }))
  const { rerender } = renderPage()
  const section = await screen.findByRole('region', { name: 'Havoladagi vazifa' })
  expect(within(section).getByText('Vazifa done-1')).toBeTruthy()
  fireEvent.click(within(section).getByRole('button', { name: 'Yopish' }))
  rerender(page())
  expect(screen.queryByRole('region', { name: 'Havoladagi vazifa' })).toBeNull()

  // O'sha bildirishnoma yana bosilsa, vazifa yana ochiladi
  state.search = 'id=done-1'
  rerender(page())
  expect(await screen.findByRole('region', { name: 'Havoladagi vazifa' })).toBeTruthy()
  cleanup()

  answer((url) => url === '/api/tasks/done-1', () => Response.json({ error: 'Vazifa topilmadi' }, { status: 404 }))
  renderPage()
  expect((await screen.findByRole('alert')).textContent).toBe('Vazifa topilmadi')
  cleanup()

  // Taxtadagi vazifa alohida ko'rsatilmaydi, unga aylantiriladi
  state.search = 'id=t1'
  renderPage()
  await screen.findByText('Vazifa t1')
  expect(Element.prototype.scrollIntoView).toHaveBeenCalledOnce()
  expect(screen.queryByRole('region', { name: 'Havoladagi vazifa' })).toBeNull()
})

it("liddan yaratilgan kechikkan vazifada lid nomi va muddat sanasi ko'rinadi, qidiruv ham lid nomini topadi", async () => {
  const task = { ...makeTask('t1'), dueAt: new Date(2020, 11, 24, 10).toISOString(), lead: { id: 'l-1', name: 'Dilnoza', title: null } }
  answer((url) => url.includes('preset=all_buckets'), () => Response.json({ buckets: { overdue: [task] }, totals: { overdue: 1 } }))
  renderPage()
  await screen.findByText('Vazifa t1')

  expect(screen.getByText('Dilnoza')).toBeTruthy()
  expect(screen.queryByText('Kontaktsiz')).toBeNull()
  expect(screen.getByText(/^Kechikkan, .*24/)).toBeTruthy()

  fireEvent.change(screen.getByLabelText('Vazifalarni qidirish'), { target: { value: 'dilnoza' } })
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 400)))
  expect(screen.getByText('Vazifa t1')).toBeTruthy()
})

it("ro'yxat ichidagi Escape faqat ro'yxatni yopadi, keyingisi formani", async () => {
  renderPage()
  await screen.findByText('Vazifa t1')
  fireEvent.click(await screen.findByRole('button', { name: "Vazifa qo'shish" }))
  const contact = screen.getByLabelText('Kontakt')
  fireEvent.focus(contact)

  fireEvent.keyDown(contact, { key: 'Escape' })
  expect(screen.getByPlaceholderText('Nima qilinishi kerak?')).toBeTruthy()
  fireEvent.keyDown(contact, { key: 'Escape' })
  expect(screen.queryByPlaceholderText('Nima qilinishi kerak?')).toBeNull()

  // To'ldirilgan forma Escape bilan yopilmaydi: yozilganlar yo'qolmasin
  fireEvent.click(screen.getByRole('button', { name: "Vazifa qo'shish" }))
  const title = screen.getByPlaceholderText<HTMLInputElement>('Nima qilinishi kerak?')
  fireEvent.change(title, { target: { value: 'Muhim ish' } })
  fireEvent.keyDown(title, { key: 'Escape' })
  expect(screen.getByPlaceholderText<HTMLInputElement>('Nima qilinishi kerak?').value).toBe('Muhim ish')
})

it("oylik ko'rinish bugungi ustundan ochiladi", async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 31, 12) })
  try {
    renderPage()
    await screen.findByText('Vazifa t1')
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled()

    fireEvent.click(screen.getByText('Oylik'))
    await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalledOnce())
    expect((vi.mocked(Element.prototype.scrollIntoView).mock.contexts[0] as Element).textContent).toMatch(/31-DEK/)
  } finally {
    vi.useRealTimers()
  }
})

it("qidiruv kartadagi tur nomi va ijrochi bo'yicha ham topadi", async () => {
  const board = [
    { ...makeTask('t1'), type: 'meet' },
    { ...makeTask('t2'), assignees: [{ id: 'u1', name: 'Dilnoza' }] },
  ]
  answer((url) => url.includes('preset=all_buckets'), () => Response.json({ buckets: { today: board }, totals: { today: 2 } }))
  renderPage()
  await screen.findByText('Vazifa t1')

  fireEvent.change(screen.getByLabelText('Vazifalarni qidirish'), { target: { value: 'uchrashuv' } })
  await waitFor(() => expect(screen.queryByText('Vazifa t2')).toBeNull())
  expect(screen.getByText('Vazifa t1')).toBeTruthy()

  fireEvent.change(screen.getByLabelText('Vazifalarni qidirish'), { target: { value: 'dilnoza' } })
  await waitFor(() => expect(screen.queryByText('Vazifa t1')).toBeNull())
  expect(screen.getByText('Vazifa t2')).toBeTruthy()
})

it("boshqa xodim o'zgartirgan vazifalar taxtada o'zi yangilanadi, ochiq tahrirga tegilmaydi", async () => {
  state.permissions = { edit: true, edit_all: true }
  let board = [makeTask('t1')]
  answer((url) => url.includes('preset=all_buckets'), () => Response.json({ buckets: { today: board }, totals: { today: board.length } }))
  answer((url) => url === '/api/tasks/t2', () => Response.json({ task: makeTask('t2') }))
  const { rerender } = renderPage()
  await screen.findByText('Vazifa t1')

  board = [makeTask('t2')]
  act(() => void window.dispatchEvent(new Event('focus')))
  expect(await screen.findByText('Vazifa t2')).toBeTruthy()
  expect(screen.queryByText('Vazifa t1')).toBeNull()

  fireEvent.click(await screen.findByRole('button', { name: 'Vazifani tahrirlash' }))
  board = []
  state.notifications = [{ key: 'n1', type: 'task_created' }]
  rerender(page())
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)))
  expect(screen.getByPlaceholderText('Vazifa nomi')).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: 'Vazifani tahrirlash' }))
  state.notifications = [{ key: 'n2', type: 'task_created' }, ...state.notifications]
  rerender(page())
  await waitFor(() => expect(screen.queryByText('Vazifa t2')).toBeNull())
})

it("taxta yuklanmasa bo'sh ustunlar emas, xato va qayta urinish ko'rsatiladi", async () => {
  let failed = true
  answer((url) => failed && url.includes('preset=all_buckets'), () => Response.json({ error: 'Server xatosi' }, { status: 500 }))
  renderPage()
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toContain('Server xatosi')
  expect(screen.queryByText("Bu ustunda hali vazifa yo'q.")).toBeNull()
  expect(screen.queryByText('0 vazifa')).toBeNull()

  failed = false
  fireEvent.click(within(alert).getByRole('button', { name: 'Qayta urinish' }))
  expect(await screen.findByText('Vazifa t1')).toBeTruthy()
  expect(screen.queryByRole('alert')).toBeNull()
})
