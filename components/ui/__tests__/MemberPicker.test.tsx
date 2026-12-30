import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { MemberPicker } from '../MemberPicker'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it("filial almashganda oldingi filialning kech javobi ro'yxatga tushmaydi", async () => {
  const answer: Record<string, (response: Response) => void> = {}
  vi.stubGlobal('fetch', vi.fn((url: string) => new Promise<Response>((resolve) => { answer[url.split('orgUnitId=')[1]!] = resolve })))
  const { rerender } = render(<MemberPicker value={null} onChange={vi.fn()} orgUnitId="b-1" />)
  fireEvent.focus(screen.getByPlaceholderText('Xodimni tanlang'))
  rerender(<MemberPicker value={null} onChange={vi.fn()} orgUnitId="b-2" />)

  answer['b-2']!(Response.json({ members: [{ user: { id: 'u-2', name: 'Vali', email: null } }] }))
  expect(await screen.findByText('Vali')).toBeDefined()
  await act(async () => answer['b-1']!(Response.json({ members: [{ user: { id: 'u-1', name: 'Ali', email: null } }] })))
  expect(screen.queryByText('Ali')).toBeNull()
})

it("har ochilish va filial uchun bitta so'rov yuboriladi, xatodan keyin qayta ochilganda takrorlanadi", async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const load = vi.fn(async (_url: string) => Response.json({ members: [{ user: { id: 'u-1', name: 'Ali', email: null } }] }))
  load.mockResolvedValueOnce(Response.json({ error: 'xato' }, { status: 500 }))
  vi.stubGlobal('fetch', load)
  const { rerender } = render(<MemberPicker value={null} onChange={vi.fn()} orgUnitId="b-1" />)
  const input = screen.getByPlaceholderText('Xodimni tanlang')
  const reopen = () => {
    fireEvent.keyDown(input, { key: 'Escape' })
    fireEvent.click(input)
  }
  expect(load).not.toHaveBeenCalled()

  fireEvent.focus(input)
  await screen.findByRole('alert')
  reopen()
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByText('Yuklanmoqda...')).toBeDefined()
  await screen.findByText('Ali')
  reopen()
  expect(load).toHaveBeenCalledTimes(2)

  rerender(<MemberPicker value={null} onChange={vi.fn()} orgUnitId="b-2" />)
  expect(screen.queryByText('Ali')).toBeNull()
  expect(screen.getByText('Yuklanmoqda...')).toBeDefined()
  await screen.findByText('Ali')
  expect(load).toHaveBeenCalledTimes(3)
})

it.each([
  { bottom: 750, opensUp: true },
  { bottom: 300, opensUp: false },
])("maydon pastki chegarada bo'lsa ro'yxat tepaga ochiladi (pastki cheti $bottom)", async ({ bottom, opensUp }) => {
  vi.stubGlobal('innerHeight', 768)
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ members: [{ user: { id: 'u-1', name: 'Ali', email: 'ali@crmfy.test' } }] })))
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ top: bottom - 40, bottom } as DOMRect)
  render(<MemberPicker value={null} onChange={vi.fn()} />)

  fireEvent.focus(screen.getByPlaceholderText('Xodimni tanlang'))

  const list = (await screen.findByText('Ali')).closest('.absolute')
  expect(list?.classList.contains('bottom-full')).toBe(opensUp)
})

it("\"@\" bilan yozilgan ism ham topiladi", async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ members: [
    { user: { id: 'u-1', name: 'Ali', email: null } },
    { user: { id: 'u-2', name: 'Vali Karimov', email: null } },
  ] })))
  render(<MemberPicker value={null} onChange={vi.fn()} />)
  const input = screen.getByPlaceholderText('Xodimni tanlang')
  fireEvent.focus(input)
  await screen.findByText('Ali')

  fireEvent.change(input, { target: { value: '@' } })
  expect(screen.getByText('Ali')).toBeDefined()
  fireEvent.change(input, { target: { value: '@vali' } })
  expect(screen.getByText('Vali Karimov')).toBeDefined()
  expect(screen.queryByText('Ali')).toBeNull()
})
