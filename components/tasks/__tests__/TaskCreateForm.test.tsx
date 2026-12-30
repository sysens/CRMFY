import { useState } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  toast: { error: vi.fn(), success: vi.fn() },
}))

vi.mock('sonner', () => ({ toast: mocks.toast }))
vi.mock('@/lib/client/api', () => ({ api: { tasks: { create: mocks.create } }, ApiError: class extends Error {} }))

import { TaskCreateForm } from '../components/TaskCreateForm'
import { useTaskForm } from '../hooks/useTaskForm'

function CreateForm({ onCreated }: { onCreated: () => void }) {
  const { form, setForm, saving, handleCreate } = useTaskForm()
  return (
    <TaskCreateForm
      form={form}
      setForm={setForm}
      saving={saving}
      onSubmit={(event) => void handleCreate(event, onCreated)}
      onCancel={vi.fn()}
    />
  )
}

function fill(label: RegExp | string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

describe('TaskCreateForm', () => {
  beforeEach(() => {
    mocks.create.mockReset().mockResolvedValue({})
    mocks.toast.success.mockClear()
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({})))
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it("tanlangan sana va vaqtni o'zgartirmasdan saqlaydi", async () => {
    vi.stubEnv('TZ', 'Asia/Tashkent')
    const onCreated = vi.fn()
    const { container } = render(<CreateForm onCreated={onCreated} />)

    fireEvent.change(screen.getByPlaceholderText('Nima qilinishi kerak?'), { target: { value: "Qo'ng'iroq qilish" } })
    fill(/Muddati/, '2027-01-15')
    fill('Vaqti', '14:30')
    fill('Eslatma sanasi', '2027-01-14')
    fill('Eslatma vaqti', '10:05')

    // Formani faqat bitta tugma yuboradi
    const submitButtons = [...container.querySelectorAll('button')].filter((button) => button.type === 'submit')
    expect(submitButtons.map((button) => button.textContent)).toEqual(['Vazifani saqlash'])
    expect(mocks.create).not.toHaveBeenCalled()

    fireEvent.click(submitButtons[0])

    await waitFor(() => expect(onCreated).toHaveBeenCalledOnce())
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({
        dueAt: '2027-01-15T09:30:00.000Z',
        reminderAt: '2027-01-14T05:05:00.000Z',
      })
    )
    expect(mocks.toast.success).toHaveBeenCalledWith('Vazifa yaratildi')
  })

  it("yili to'liq yozilmagan sanani saqlamaydi", () => {
    render(<CreateForm onCreated={vi.fn()} />)

    fireEvent.change(screen.getByPlaceholderText('Nima qilinishi kerak?'), { target: { value: "Qo'ng'iroq qilish" } })
    fill(/Muddati/, '0026-12-30')
    fill('Eslatma sanasi', '0026-12-29')
    fill('Eslatma vaqti', '10:05')
    fireEvent.click(screen.getByRole('button', { name: 'Vazifani saqlash' }))

    expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([
      "Noto'g'ri sana formati",
      "Noto'g'ri eslatma sanasi",
    ])
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it("eslatma sanasi tanlansa vaqti 09:00 bo'ladi, eslatmani tozalab saqlash mumkin", async () => {
    const onCreated = vi.fn()
    render(<CreateForm onCreated={onCreated} />)
    const reminderTime = screen.getByLabelText<HTMLInputElement>('Eslatma vaqti')
    expect(reminderTime.value).toBe('')

    fireEvent.change(screen.getByPlaceholderText('Nima qilinishi kerak?'), { target: { value: "Qo'ng'iroq qilish" } })
    fill('Eslatma sanasi', '2027-01-14')
    expect(reminderTime.value).toBe('09:00')

    fireEvent.click(screen.getByRole('button', { name: 'Eslatmani tozalash' }))
    expect(reminderTime.value).toBe('')
    expect(screen.queryByRole('button', { name: 'Eslatmani tozalash' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Vazifani saqlash' }))
    await waitFor(() => expect(onCreated).toHaveBeenCalledOnce())
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ reminderAt: undefined }))
  })

  it("bo'sh nomni o'zbekcha sababi bilan rad etadi, standart muddat kun oxiri", () => {
    render(<CreateForm onCreated={vi.fn()} />)

    expect(screen.getByLabelText<HTMLInputElement>('Vaqti').value).toBe('23:59')
    const title = screen.getByLabelText<HTMLInputElement>(/Vazifa nomi/)
    // Brauzerning o'z xabari formani to'xtatib qo'ymasin
    expect(title.required).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Vazifani saqlash' }))
    expect(screen.getByRole('alert').textContent).toBe('Vazifa nomi majburiy')
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it("o'tib ketgan eslatma vaqtini qabul qilmaydi", () => {
    vi.stubEnv('TZ', 'Asia/Tashkent')
    vi.useFakeTimers({ now: new Date('2026-12-28T10:00:00.000Z'), toFake: ['Date'] })
    render(<CreateForm onCreated={vi.fn()} />)

    fill(/Vazifa nomi/, "Qo'ng'iroq qilish")
    fill('Eslatma sanasi', '2026-12-28')
    fireEvent.click(screen.getByRole('button', { name: 'Vazifani saqlash' }))

    expect(screen.getByRole('alert').textContent).toBe("Eslatma vaqti o'tib ketgan")
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('standart muddat — mahalliy bugungi kun', () => {
    vi.stubEnv('TZ', 'Asia/Tashkent')
    // Toshkentda 29-dekabr 01:00, UTC da hali 28-dekabr
    vi.useFakeTimers({ now: new Date('2026-12-28T20:00:00.000Z'), toFake: ['Date'] })

    render(<CreateForm onCreated={vi.fn()} />)

    expect(screen.getByLabelText<HTMLInputElement>(/Muddati/).value).toBe('2026-12-29')
  })

  it('tunda ochiq qolgan sahifada forma ochilganda kechagi emas, bugungi kun turadi', () => {
    vi.stubEnv('TZ', 'Asia/Tashkent')
    vi.useFakeTimers({ now: new Date('2026-12-28T10:00:00.000Z'), toFake: ['Date'] })
    // Forma holati sahifada turadi, formaning o'zi esa keyin ochiladi
    function Page() {
      const { form, setForm, saving } = useTaskForm()
      const [open, setOpen] = useState(false)
      return open ? (
        <TaskCreateForm form={form} setForm={setForm} saving={saving} onSubmit={vi.fn()} onCancel={vi.fn()} />
      ) : (
        <button onClick={() => setOpen(true)}>Ochish</button>
      )
    }
    render(<Page />)

    vi.setSystemTime(new Date('2026-12-29T04:00:00.000Z'))
    fireEvent.click(screen.getByText('Ochish'))
    expect(screen.getByLabelText<HTMLInputElement>(/Muddati/).value).toBe('2026-12-29')
  })

  it("matndagi < va > belgilarini saqlaydi, muddat vaqti tozalansa saqlamaydi", async () => {
    const onCreated = vi.fn()
    render(<CreateForm onCreated={onCreated} />)
    fireEvent.change(screen.getByPlaceholderText('Nima qilinishi kerak?'), { target: { value: 'IELTS > 6.5 bo\'lsa <hujjat>' } })
    fill('Vaqti', '')
    fireEvent.click(screen.getByRole('button', { name: 'Vazifani saqlash' }))
    expect(screen.getByRole('alert').textContent).toBe('Muddat vaqtini kiriting')
    expect(mocks.create).not.toHaveBeenCalled()

    fill('Vaqti', '10:00')
    fireEvent.click(screen.getByRole('button', { name: 'Vazifani saqlash' }))
    await waitFor(() => expect(onCreated).toHaveBeenCalledOnce())
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ title: 'IELTS > 6.5 bo\'lsa <hujjat>' }))
  })

  it("mas'ulni faqat tasks:edit_all huquqi bor xodim tanlaydi", async () => {
    const renderForm = (tasks: Record<string, boolean>) => {
      vi.stubGlobal('fetch', vi.fn(async (url: string) =>
        Response.json(url === '/api/me/permissions' ? { permissions: { tasks } } : {})
      ))
      return render(
        <SWRConfig value={{ provider: () => new Map() }}>
          <CreateForm onCreated={vi.fn()} />
        </SWRConfig>
      )
    }

    const { unmount } = renderForm({ create: true })
    expect(await screen.findByText('Vazifa sizga biriktiriladi.')).toBeTruthy()
    unmount()

    renderForm({ create: true, edit_all: true })
    expect(await screen.findByPlaceholderText('Tanlanmasa, sizga biriktiriladi')).toBeTruthy()
    expect(screen.queryByText('Vazifa sizga biriktiriladi.')).toBeNull()
  })
})
