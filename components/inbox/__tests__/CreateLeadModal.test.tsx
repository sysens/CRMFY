import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'

const mocks = vi.hoisted(() => ({
  toast: { error: vi.fn(), success: vi.fn() },
  fetchWithCsrf: vi.fn(),
}))

vi.mock('sonner', () => ({ toast: mocks.toast }))
vi.mock('@/lib/client/fetch-with-csrf', () => ({ fetchWithCsrf: mocks.fetchWithCsrf }))
vi.mock('@/lib/client/hooks/use-workspace-settings', () => ({
  useWorkspaceSettings: () => ({ settings: { defaultCurrency: 'USD' }, isEnabled: () => false }),
}))
vi.mock('@/lib/client/entity-preferences', () => ({
  fetchServiceTypes: vi.fn(async () => []),
  fetchUniversitiesForPreference: vi.fn(async () => []),
  fetchUniversityDetails: vi.fn(async () => null),
}))
vi.mock('@/components/ui/select', () => ({
  Select: ({ children, value, onValueChange }: { children: React.ReactNode; value?: string; onValueChange: (value: string) => void }) => (
    <select value={value ?? ''} onChange={(event) => onValueChange(event.target.value)}>
      <option value="" />
      {children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SelectItem: ({ value, children }: { value: string; children: React.ReactNode }) => <option value={value}>{children}</option>,
}))

import { api } from '@/lib/client/api'
import { fetchServiceTypes } from '@/lib/client/entity-preferences'
import type { Conversation } from '@/lib/types/inbox'
import { CreateLeadModal } from '../CreateLeadModal'

const conversation = () => ({ id: 'a', contact: { id: 'c-1', name: 'Ali Valiyev' } }) as unknown as Conversation

function modal(props: Partial<ComponentProps<typeof CreateLeadModal>> = {}) {
  return (
    <CreateLeadModal open onClose={vi.fn()} conversationId="a" conversation={conversation()} onCreated={vi.fn()} {...props} />
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.fetchWithCsrf.mockImplementation(async () => new Response('{}'))
  vi.spyOn(api, 'request').mockImplementation(async (url: string) =>
    (url.includes('/stages')
      ? { stages: [{ id: 's-1', name: 'Yangi' }] }
      : { pipelines: [{ id: 'p-1', name: 'Sotuv' }] }) as never
  )
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it('keeps what the operator typed when the chat list refreshes', async () => {
  const { rerender } = render(modal())
  const firstName = await screen.findByDisplayValue('Ali')
  fireEvent.change(firstName, { target: { value: 'Alisher' } })

  rerender(modal())

  expect(screen.getByDisplayValue('Alisher')).toBeTruthy()
})

it('sends the exact amount and refuses a negative one', async () => {
  render(modal())
  fireEvent.change(screen.getByPlaceholderText('Bitim nomini kiriting'), { target: { value: 'Kurs' } })
  fireEvent.change((await screen.findByText('Sotuv')).closest('select')!, { target: { value: 'p-1' } })
  await screen.findByText('Yangi')
  const amount = screen.getByPlaceholderText('0')

  fireEvent.change(amount, { target: { value: '-5' } })
  fireEvent.click(screen.getByRole('button', { name: 'Bitim yaratish' }))
  expect(mocks.toast.error).toHaveBeenCalledTimes(1)
  expect(mocks.fetchWithCsrf).not.toHaveBeenCalled()

  fireEvent.change(amount, { target: { value: '1500.50' } })
  fireEvent.click(screen.getByRole('button', { name: 'Bitim yaratish' }))
  await waitFor(() => expect(mocks.fetchWithCsrf).toHaveBeenCalledTimes(1))
  expect(JSON.parse(mocks.fetchWithCsrf.mock.calls[0][1].body)).toMatchObject({
    entityType: 'deal', valueCents: 150050, pipelineId: 'p-1', stageId: 's-1',
  })
})

it('sends the name only when the operator changed it, so the contact is not renamed by accident', async () => {
  render(modal({ canCreateDeal: false }))
  const firstName = await screen.findByDisplayValue('Ali')
  fireEvent.change(screen.getByPlaceholderText('Lid nomini kiriting'), { target: { value: 'Kurs' } })
  const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Lid yaratish' }))
  const sent = (call: number) => JSON.parse(mocks.fetchWithCsrf.mock.calls[call][1].body)

  mocks.fetchWithCsrf.mockImplementation(async () => new Response('{"error":"xato"}', { status: 409 }))
  submit()
  await waitFor(() => expect(mocks.fetchWithCsrf).toHaveBeenCalledTimes(1))
  expect(sent(0)).not.toHaveProperty('contactName')

  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Lid yaratish' }).disabled).toBe(false))
  fireEvent.change(firstName, { target: { value: 'Alisher' } })
  submit()
  await waitFor(() => expect(mocks.fetchWithCsrf).toHaveBeenCalledTimes(2))
  expect(sent(1).contactName).toBe('Alisher Valiyev')
})

it('refuses a blank title and an impossible age before sending', async () => {
  render(modal({ canCreateDeal: false }))
  await screen.findByDisplayValue('Ali')
  const title = screen.getByLabelText('Lid nomi *')
  const submit = screen.getByRole<HTMLButtonElement>('button', { name: 'Lid yaratish' })

  fireEvent.change(title, { target: { value: '   ' } })
  expect(submit.disabled).toBe(true)

  fireEvent.change(title, { target: { value: ' Kurs ' } })
  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '500' } })
  fireEvent.click(submit)
  expect(mocks.toast.error).toHaveBeenCalledWith("Mijozning yoshi 1 dan 120 gacha butun son bo'lishi kerak")
  expect(mocks.fetchWithCsrf).not.toHaveBeenCalled()

  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '19' } })
  fireEvent.click(submit)
  await waitFor(() => expect(mocks.fetchWithCsrf).toHaveBeenCalledTimes(1))
  expect(JSON.parse(mocks.fetchWithCsrf.mock.calls[0][1].body)).toMatchObject({ dealTitle: 'Kurs', contactAge: 19 })
})

it('lets the operator take back an optional choice', async () => {
  vi.mocked(fetchServiceTypes).mockResolvedValueOnce([{ id: 'st-1', key: 'general', name: 'Umumiy' }] as never)
  vi.mocked(api.request).mockImplementation(async () => ({
    definitions: [
      { id: 'f-1', label: 'Shahar', type: 'single_select', optionsJson: ['Toshkent'], required: false },
      { id: 'f-2', label: 'Tillar', type: 'multi_select', optionsJson: ['Ingliz', 'Nemis'], required: false },
    ],
  }) as never)
  render(modal({ canCreateDeal: false }))
  const city = (await screen.findByText('Toshkent')).closest('select')!
  fireEvent.change(screen.getByPlaceholderText('Lid nomini kiriting'), { target: { value: 'Kurs' } })

  fireEvent.change(city, { target: { value: 'Toshkent' } })
  fireEvent.change(city, { target: { value: screen.getByRole<HTMLOptionElement>('option', { name: 'Tanlanmagan' }).value } })
  fireEvent.click(screen.getByRole('button', { name: 'Ingliz' }))
  fireEvent.click(screen.getByRole('button', { name: 'Ingliz' }))
  fireEvent.click(screen.getByRole('button', { name: 'Lid yaratish' }))

  await waitFor(() => expect(mocks.fetchWithCsrf).toHaveBeenCalledTimes(1))
  expect(JSON.parse(mocks.fetchWithCsrf.mock.calls[0][1].body).customFields).toEqual([
    { fieldId: 'f-1', value: null },
    { fieldId: 'f-2', value: [] },
  ])
})

it('drops the stage when the pipeline changes and starts clean after it is reopened', async () => {
  vi.mocked(api.request).mockImplementation((async (url: string) => {
    if (url.includes('/p-2/stages')) return new Promise(() => {})
    if (url.includes('/stages')) return { stages: [{ id: 's-1', name: 'Yangi' }] }
    return { pipelines: [{ id: 'p-1', name: 'Sotuv' }, { id: 'p-2', name: 'Viza' }] }
  }) as never)
  const { rerender } = render(modal())
  fireEvent.change(screen.getByPlaceholderText('Bitim nomini kiriting'), { target: { value: 'Kurs' } })
  const pipeline = (await screen.findByText('Sotuv')).closest('select')!
  const submit = screen.getByRole<HTMLButtonElement>('button', { name: 'Bitim yaratish' })
  fireEvent.change(pipeline, { target: { value: 'p-1' } })
  await waitFor(() => expect(submit.disabled).toBe(false))
  fireEvent.change(pipeline, { target: { value: 'p-2' } })
  expect(submit.disabled).toBe(true)

  rerender(modal({ open: false }))
  rerender(modal())
  expect(screen.getByPlaceholderText<HTMLInputElement>('Bitim nomini kiriting').value).toBe('')
  expect(screen.getByDisplayValue('Ali')).toBeTruthy()
})

it('ignores the stages of the earlier pipeline when they arrive last', async () => {
  let answerFirst = (_data: { stages: { id: string; name: string }[] }) => {}
  vi.mocked(api.request).mockImplementation((async (url: string) => {
    if (url.includes('/p-1/stages')) return new Promise((resolve) => { answerFirst = resolve })
    if (url.includes('/stages')) return { stages: [{ id: 's-2', name: 'Hujjatlar' }] }
    return { pipelines: [{ id: 'p-1', name: 'Sotuv' }, { id: 'p-2', name: 'Viza' }] }
  }) as never)
  render(modal())
  const pipeline = (await screen.findByText('Sotuv')).closest('select')!
  fireEvent.change(pipeline, { target: { value: 'p-1' } })
  fireEvent.change(pipeline, { target: { value: 'p-2' } })
  await screen.findByText('Hujjatlar')

  await act(async () => answerFirst({ stages: [{ id: 's-1', name: 'Yangi' }] }))

  expect(screen.queryByText('Yangi')).toBeNull()
  expect(screen.getByText('Hujjatlar').closest('select')!.value).toBe('s-2')
})

it('offers only what the role may create', () => {
  render(modal({ canCreateDeal: false }))

  expect(screen.getAllByRole('radio')).toHaveLength(1)
  expect(screen.getByRole('button', { name: 'Lid yaratish' })).toBeTruthy()
  expect(api.request).not.toHaveBeenCalledWith(expect.stringContaining('/api/pipelines'))
})
