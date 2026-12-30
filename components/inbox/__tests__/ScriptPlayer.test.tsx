import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { ScriptPlayer } from '../ScriptPlayer'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('shows a load error instead of the empty state when the request is refused', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'x' }), { status: 403 })))
  render(<ScriptPlayer onClose={vi.fn()} />)

  expect((await screen.findByRole('alert')).textContent).toContain("Skriptlarni yuklab bo'lmadi")
  expect(screen.queryByText(/Skriptlar yo'q/)).toBeNull()
})

it('disables options that lead nowhere and still offers the child steps', async () => {
  const node = (id: string, title: string, parentId: string | null, options: unknown = null) => ({
    id, title, parentId, options, type: 'question', content: `${title} matni`, order: 0,
  })
  const script = {
    id: 'sc-1',
    name: 'Skript',
    nodes: [
      node('root', 'Boshlash', null, [
        { label: 'Ha', nextNodeId: 'yes' },
        { label: "Yo'q" },
        { label: 'Eski', nextNodeId: 'deleted' },
      ]),
      node('yes', 'Rozi', 'root'),
      node('later', 'Keyingi qadam', 'root'),
    ],
  }
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ scripts: [script] })))
  render(<ScriptPlayer onClose={vi.fn()} />)
  fireEvent.click(await screen.findByText('Skript'))

  const option = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement
  expect(option('Ha').disabled).toBe(false)
  expect(option("Yo'q").disabled).toBe(true)
  expect(option('Eski').disabled).toBe(true)
  // "Rozi" variant orqali ochiladi — ikkinchi marta ko'rsatilmaydi
  expect(screen.queryByRole('button', { name: 'Rozi' })).toBeNull()

  fireEvent.click(option('Keyingi qadam'))
  expect(screen.getByText('Keyingi qadam matni')).toBeTruthy()
})

it('starts a script whose first step points to a step that was deleted earlier', async () => {
  const node = { id: 'b', title: 'Taklif', parentId: 'deleted', options: null, type: 'question', content: 'Taklif matni', order: 1 }
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ scripts: [{ id: 'sc-1', name: 'Skript', nodes: [node] }] })))
  render(<ScriptPlayer onClose={vi.fn()} />)

  fireEvent.click(await screen.findByText('Skript'))
  expect(screen.getByText('Taklif matni')).toBeTruthy()
})
