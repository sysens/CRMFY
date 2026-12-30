import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ fetchWithCsrf: vi.fn(async () => new Response('{}')) }))
vi.mock('@/lib/client/fetch-with-csrf', () => ({ fetchWithCsrf: mocks.fetchWithCsrf }))

import { LinkModal } from '../LinkModal'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('links the chat to a contact found by name, without typing an ID', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ contacts: [{ id: 'c-1', name: 'Ali Valiyev' }] }))))
  const onLinked = vi.fn()
  render(<LinkModal open onClose={vi.fn()} conversationId="a" onLinked={onLinked} />)

  fireEvent.change(screen.getByLabelText(/^Kontaktni/), { target: { value: 'ali' } })
  fireEvent.click(await screen.findByText('Ali Valiyev'))
  fireEvent.click(screen.getByRole('button', { name: "Bog'lash" }))

  await waitFor(() => expect(onLinked).toHaveBeenCalled())
  expect(mocks.fetchWithCsrf).toHaveBeenCalledWith(
    '/api/inbox/conversations/a/link',
    expect.objectContaining({ body: JSON.stringify({ contactId: 'c-1' }) })
  )
})

it('starts without a chosen contact after it is reopened', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ contacts: [{ id: 'c-1', name: 'Ali Valiyev' }] }))))
  const modal = (open: boolean) => <LinkModal open={open} onClose={vi.fn()} conversationId="a" onLinked={vi.fn()} />
  const submit = () => screen.getByRole<HTMLButtonElement>('button', { name: "Bog'lash" })
  const { rerender } = render(modal(true))
  fireEvent.change(screen.getByLabelText(/^Kontaktni/), { target: { value: 'ali' } })
  fireEvent.click(await screen.findByText('Ali Valiyev'))
  expect(submit().disabled).toBe(false)

  rerender(modal(false))
  rerender(modal(true))
  expect(submit().disabled).toBe(true)
})
