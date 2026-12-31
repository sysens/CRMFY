import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import SalesScriptsSettings from '../SalesScriptsSettings'

const confirmAsync = vi.hoisted(() => vi.fn())
vi.mock('@/lib/client/fetch-with-csrf', () => ({ fetchWithCsrf: vi.fn() }))
vi.mock('@/components/ui/confirm-dialog', () => ({ useConfirmDialog: () => ({ confirmAsync }) }))

const script = { id: 'sc-1', name: 'Sovuq qo\'ng\'iroq', description: null, isActive: false, nodes: [] }
const fetchMock = vi.fn()

beforeEach(() => {
  confirmAsync.mockReset()
  fetchMock.mockReset().mockImplementation(async () => Response.json({ scripts: [script] }))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('yangilashdan oldin saqlanmagan o\'zgarish haqida so\'raydi', async () => {
  confirmAsync.mockResolvedValue(false)
  render(<SalesScriptsSettings />)
  fireEvent.change(await screen.findByDisplayValue(script.name), { target: { value: 'Yangi nom' } })

  fireEvent.click(screen.getByRole('button', { name: 'Yangilash' }))
  await waitFor(() => expect(confirmAsync).toHaveBeenCalledTimes(1))
  expect(screen.getByDisplayValue('Yangi nom')).toBeTruthy()
  expect(fetchMock).toHaveBeenCalledTimes(1)
})

it('yangi qadam oxirgisidan keyin ulanadi', async () => {
  const node = { id: 'n-1', parentId: null, type: 'question', title: 'Salomlashish', content: 'Salom', order: 0, options: [], tags: [] }
  fetchMock.mockImplementation(async () => Response.json({ scripts: [{ ...script, nodes: [node] }] }))
  const save = vi.mocked(fetchWithCsrf).mockImplementation(async () => Response.json({ script }))
  render(<SalesScriptsSettings />)
  await screen.findByDisplayValue('Salomlashish')

  fireEvent.click(screen.getByRole('button', { name: "Qadam qo'shish" }))
  fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))

  await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
  const body = JSON.parse(String(save.mock.calls[0][1]?.body)) as { nodes: Array<{ parentId: string | null }> }
  expect(body.nodes.map((item) => item.parentId)).toEqual([null, 'n-1'])
})

it('boshlanishsiz skript e\'lon qilinmaydi, qoralama sifatida esa saqlanadi', async () => {
  const step = (id: string, parentId: string, order: number) => ({
    id, parentId, type: 'question', title: `Qadam ${id}`, content: 'Matn', order, options: [], tags: [],
  })
  fetchMock.mockImplementation(async () =>
    Response.json({ scripts: [{ ...script, isActive: true, nodes: [step('a', 'b', 0), step('b', 'a', 1)] }] })
  )
  const save = vi.mocked(fetchWithCsrf).mockReset().mockImplementation(async () => Response.json({ script }))
  render(<SalesScriptsSettings />)
  await screen.findByDisplayValue('Qadam a')

  fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
  expect(await screen.findByText(/boshlang'ich qadam kerak/)).toBeTruthy()
  expect(save).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole('switch', { name: "E'lon qilish" }))
  fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
})

it('o\'zgarish bo\'lmasa so\'ramaydi va yuklash xatosini ko\'rsatadi', async () => {
  render(<SalesScriptsSettings />)
  await screen.findByDisplayValue(script.name)

  fetchMock.mockImplementation(async () => Response.json({ error: 'Sessiya tugagan' }, { status: 401 }))
  fireEvent.click(screen.getByRole('button', { name: 'Yangilash' }))

  expect(await screen.findByText('Sessiya tugagan')).toBeTruthy()
  expect(confirmAsync).not.toHaveBeenCalled()
})
