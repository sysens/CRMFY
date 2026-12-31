import { useState } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { ContactPicker } from '../ContactPicker'
import { DealPicker } from '../DealPicker'
import { MultiMemberPicker } from '../MultiMemberPicker'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it("kontakt tanlangan bo'lsa ham yangi qidiruv yozilgani ko'rinadi, yopilganda tanlov qaytadi", async () => {
  const search = vi.fn(async (_url: string) => Response.json({ contacts: [{ id: 'c-2', name: 'Vali' }] }))
  vi.stubGlobal('fetch', search)
  function Form() {
    const [contact, setContact] = useState<{ id: string; name: string | null } | null>({ id: 'c-1', name: 'Ali' })
    return <ContactPicker value={contact} onChange={setContact} />
  }
  render(<Form />)
  const input = screen.getByLabelText<HTMLInputElement>('Kontakt tanlash')
  expect(input.value).toBe('Ali')

  fireEvent.focus(input)
  fireEvent.change(input, { target: { value: 'Val' } })
  expect(input.value).toBe('Val')
  fireEvent.keyDown(input, { key: 'Escape' })
  expect(input.value).toBe('Ali')

  // Fokus maydonda qolgan: yozilgan harf tanlangan nomga qo'shilib keladi
  fireEvent.change(input, { target: { value: 'AliV' } })
  expect(input.value).toBe('V')
  fireEvent.change(input, { target: { value: 'Vali' } })
  fireEvent.click(await screen.findByRole('button', { name: 'Vali' }))
  expect(input.value).toBe('Vali')
  expect(search.mock.calls.map(([url]) => url)).toContain('/api/contacts/search?q=Vali')
})

it.each([
  ['Kontakt tanlash', <ContactPicker key="contact" value={null} onChange={vi.fn()} />],
  ['Bitim tanlash', <DealPicker key="deal" value={null} onChange={vi.fn()} />],
])("%s: natija tanlanmasa, yozilgan matn yopilganda tanlovga o'xshab qolmaydi", async (label, picker) => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ contacts: [], deals: [] })))
  render(
    <>
      {picker}
      <button type="button">Keyingi maydon</button>
    </>
  )
  const input = screen.getByLabelText<HTMLInputElement>(label)

  fireEvent.focus(input)
  fireEvent.change(input, { target: { value: 'Ali' } })
  expect(input.value).toBe('Ali')
  fireEvent.mouseDown(document.body)
  expect(input.value).toBe('')

  // Qayta ochilganda eski matn qaytmaydi; klaviatura bilan (Tab) chiqilganda ham yopiladi
  fireEvent.click(input)
  expect(input.value).toBe('')
  fireEvent.change(input, { target: { value: 'Ali' } })
  fireEvent.focusIn(screen.getByRole('button', { name: 'Keyingi maydon' }))
  expect(input.value).toBe('')
  fireEvent.click(input)
  expect(input.value).toBe('')
})

it("kontakt maydoni ochilganda so'rov yubormasdan nima yozish kerakligini aytadi", () => {
  const search = vi.fn()
  vi.stubGlobal('fetch', search)
  render(<ContactPicker value={null} onChange={vi.fn()} />)

  fireEvent.click(screen.getByLabelText('Kontakt tanlash'))

  expect(screen.getByText('Qidirish uchun ism yoki telefon yozing')).toBeDefined()
  expect(search).not.toHaveBeenCalled()
})

it("kontakt qidiruvida sekin kelgan eski javob yangi natijani almashtirmaydi", async () => {
  const answer: Record<string, (response: Response) => void> = {}
  vi.stubGlobal('fetch', vi.fn((url: string) => new Promise<Response>((resolve) => { answer[url.split('q=')[1]!] = resolve })))
  render(<ContactPicker value={null} onChange={vi.fn()} />)
  const input = screen.getByLabelText('Kontakt tanlash')

  fireEvent.focus(input)
  fireEvent.change(input, { target: { value: 'Al' } })
  await waitFor(() => expect(answer.Al).toBeDefined())
  fireEvent.change(input, { target: { value: 'Vali' } })
  await waitFor(() => expect(answer.Vali).toBeDefined())

  answer.Vali!(Response.json({ contacts: [{ id: 'c-2', name: 'Vali' }] }))
  expect(await screen.findByRole('button', { name: 'Vali' })).toBeDefined()
  await act(async () => answer.Al!(Response.json({ contacts: [{ id: 'c-1', name: 'Alisher' }] })))
  expect(screen.queryByRole('button', { name: 'Alisher' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Vali' })).toBeDefined()
})

it("kontakt qidiruviga yarim emoji tushib qolsa ham forma yiqilmaydi", async () => {
  const search = vi.fn(async (_url: string) => Response.json({ contacts: [{ id: 'c-1', name: 'Ali' }] }))
  vi.stubGlobal('fetch', search)
  render(<ContactPicker value={null} onChange={vi.fn()} />)
  const input = screen.getByLabelText('Kontakt tanlash')

  fireEvent.focus(input)
  fireEvent.change(input, { target: { value: 'Ali\uD83D' } })
  expect(await screen.findByRole('button', { name: 'Ali' })).toBeDefined()
  expect(search).toHaveBeenCalledTimes(1)
})

it("xodimlar ro'yxati members:view huquqisiz manzildan olinadi, xatosi bo'sh ro'yxat deb ko'rsatilmaydi", async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const load = vi.fn(async (_url: string) => Response.json({ error: "Ruxsat yo'q" }, { status: 403 }))
  vi.stubGlobal('fetch', load)
  render(<MultiMemberPicker value={[]} onChange={vi.fn()} purpose="mentions" />)

  fireEvent.focus(screen.getByPlaceholderText('Ijrochilarni tanlang'))
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain("Xodimlarni yuklab bo'lmadi"))
  expect(load).toHaveBeenCalledWith('/api/settings/workspace/members?purpose=mentions')
  expect(screen.queryByText('Xodim topilmadi')).toBeNull()
})

it.each([
  [403, "Bitimlarni ko'rish huquqingiz yo'q"],
  [500, "Qidirib bo'lmadi. Qayta urinib ko'ring."],
])("bitim qidiruvi %i qaytarsa sababi aytiladi, \"topilmadi\" deyilmaydi", async (status, message) => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'xato' }, { status })))
  render(<DealPicker value={null} onChange={vi.fn()} />)

  fireEvent.focus(screen.getByLabelText('Bitim tanlash'))
  expect((await screen.findByRole('alert')).textContent).toBe(message)
  expect(screen.queryByText('Natija topilmadi')).toBeNull()
})
