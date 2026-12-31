import type { ReactNode } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { toast } from 'sonner'
import { SWRConfig } from 'swr'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import WorkflowBuilder from '@/components/settings/WorkflowBuilder'
import { api } from '@/lib/client/api'

vi.mock('@/lib/client/api', () => ({ api: { request: vi.fn() } }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
const { confirmAsync } = vi.hoisted(() => ({ confirmAsync: vi.fn() }))
vi.mock('@/components/ui/confirm-dialog', () => ({ useConfirmDialog: () => ({ confirmAsync }) }))
vi.mock('@/lib/client/hooks/use-workspace-settings', () => ({ useWorkspaceSettings: () => ({ isEnabled: () => true }) }))
vi.mock('@/components/settings/workflows/WorkflowExecutionPanel', () => ({ WorkflowExecutionPanel: () => null }))
// Radix Select jsdom'da ochilmaydi - native select bilan almashtiriladi.
vi.mock('@/components/ui/select', () => ({
  Select: ({ value, onValueChange, children }: { value: string; onValueChange: (value: string) => void; children: ReactNode }) => (
    <select value={value} onChange={(event) => onValueChange(event.target.value)}><option value="" />{children}</select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: ReactNode }) => <>{children}</>,
  SelectItem: ({ value, children }: { value: string; children: ReactNode }) => <option value={value}>{children}</option>,
}))

const NAME_PLACEHOLDER = 'Yangi lid kelib tushganda...'
const saved = {
  id: 'wf-1',
  name: 'Saqlangan',
  description: null,
  trigger: { type: 'deal_created' },
  isActive: true,
  nodes: [{ id: 'n1', type: 'update_status', config: { status: 'won' }, position: { x: 0, y: 0 }, nextNodes: [] }],
}

const nameInput = () => screen.getByPlaceholderText<HTMLInputElement>(NAME_PLACEHOLDER)

/** Berilgan variant bor select'dagi barcha qiymatlar. */
function optionsNextTo(value: string): string[] {
  const select = screen.getAllByRole('combobox').find((node) => node.querySelector(`option[value="${value}"]`))
  return Array.from(select?.querySelectorAll('option') ?? []).map((option) => option.value).filter(Boolean)
}

describe('WorkflowBuilder', () => {
  beforeEach(() => {
    // jsdom'da scrollIntoView yo'q.
    Element.prototype.scrollIntoView = vi.fn()
    vi.mocked(api.request).mockReset().mockResolvedValue({})
    confirmAsync.mockReset().mockResolvedValue(true)
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ workflows: [saved] })))
    render(<SWRConfig value={{ provider: () => new Map() }}><WorkflowBuilder /></SWRConfig>)
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('opens an empty form after a workflow was created', async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Yangi jarayon' }))
    fireEvent.change(nameInput(), { target: { value: 'Birinchi' } })
    fireEvent.click(screen.getByRole('button', { name: 'Kutish' }))
    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
    await waitFor(() => expect(screen.queryByPlaceholderText(NAME_PLACEHOLDER)).toBeNull())

    fireEvent.click(screen.getByRole('button', { name: 'Yangi jarayon' }))
    expect(nameInput().value).toBe('')
    expect(screen.queryByText('1. Kutish')).toBeNull()
  })

  it('drops cancelled edits when the same workflow is opened again', async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Jarayonni tahrirlash' }))
    fireEvent.change(nameInput(), { target: { value: 'Bekor qilinadi' } })
    fireEvent.click(screen.getByRole('button', { name: 'Bekor qilish' }))
    await waitFor(() => expect(screen.queryByPlaceholderText(NAME_PLACEHOLDER)).toBeNull())

    fireEvent.click(screen.getByRole('button', { name: 'Jarayonni tahrirlash' }))
    expect(nameInput().value).toBe('Saqlangan')
  })

  it.each([
    ['Escape', () => fireEvent.keyDown(nameInput(), { key: 'Escape' })],
    ['the cancel button', () => fireEvent.click(screen.getByRole('button', { name: 'Bekor qilish' }))],
  ])('asks before %s throws away unsaved changes', async (_way, close) => {
    fireEvent.click(await screen.findByRole('button', { name: 'Jarayonni tahrirlash' }))
    fireEvent.change(nameInput(), { target: { value: 'Uzun ish' } })
    confirmAsync.mockResolvedValueOnce(false)
    close()
    await waitFor(() => expect(confirmAsync).toHaveBeenCalledTimes(1))
    expect(nameInput().value).toBe('Uzun ish')

    fireEvent.change(nameInput(), { target: { value: 'Saqlangan' } })
    close()
    await waitFor(() => expect(screen.queryByPlaceholderText(NAME_PLACEHOLDER)).toBeNull())
    expect(confirmAsync).toHaveBeenCalledTimes(1)
  })

  it('offers each lead stage once and keeps a default one that is already chosen', async () => {
    cleanup()
    const status = (value: string) => ({
      ...saved,
      trigger: { type: 'lead_created' },
      nodes: [{ ...saved.nodes[0], config: { status: value } }],
    })
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ workflows: [status('CONTACTED')] })))
    const stage = (id: string, name: string, isCustom: boolean) => ({ id, name, isCustom, isConversion: false })
    vi.mocked(api.request).mockImplementation(async (url: string) =>
      url.startsWith('/api/pipelines')
        ? { pipelines: [{ id: 'p-1', name: 'Call Center' }] }
        : url.includes('pipelineId')
          ? { stages: [stage('own-new', 'Yangi lid', true), stage('own-contacted', 'Aloqa qilindi', true)] }
          : { stages: [stage('NEW', 'Yangi lid', false), stage('CONTACTED', 'Aloqa qilindi', false)] }
    )
    render(<SWRConfig value={{ provider: () => new Map() }}><WorkflowBuilder /></SWRConfig>)
    fireEvent.click(await screen.findByRole('button', { name: 'Jarayonni tahrirlash' }))
    fireEvent.click(screen.getByText(/^1\. Status/))

    await waitFor(() => expect(optionsNextTo('own-new')).toEqual(['own-new', 'own-contacted', 'CONTACTED']))
    const select = screen.getAllByRole('combobox').find((node) => node.querySelector('option[value="own-new"]'))!
    fireEvent.change(select, { target: { value: 'own-contacted' } })
    expect(optionsNextTo('own-new')).toEqual(['own-new', 'own-contacted'])
  })

  it('offers the priorities by name and forgets the text of another field', async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Yangi jarayon' }))
    fireEvent.change(nameInput(), { target: { value: 'Muhimlik' } })
    fireEvent.click(screen.getByRole('button', { name: "Maydonni o'zgartirish" }))
    fireEvent.change(screen.getByLabelText('Yangi qiymat'), { target: { value: 'juda shoshilinch' } })
    const select = (option: string) =>
      screen.getAllByRole('combobox').find((node) => node.querySelector(`option[value="${option}"]`))!
    fireEvent.change(select('priority'), { target: { value: 'priority' } })
    expect(optionsNextTo('high')).toEqual(['low', 'medium', 'high'])
    expect(screen.getByText("To'ldirilmagan")).toBeTruthy()
    fireEvent.change(select('high'), { target: { value: 'high' } })

    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
    await waitFor(() => expect(api.request).toHaveBeenCalled())
    const body = JSON.parse(String(vi.mocked(api.request).mock.calls[0]?.[1]?.body))
    expect(body.nodes[0].config).toEqual({ field: 'priority', value: 'high' })
  })

  it('brings the settings of an opened step into view, also when it is opened again', async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Jarayonni tahrirlash' }))
    const step = screen.getByRole('button', { name: /^1\. Status/ })
    for (const times of [1, 2]) {
      step.focus()
      fireEvent.click(step)
      const settings = screen.getByRole('group', { name: /^Status/ })
      expect(document.activeElement).toBe(settings)
      expect(vi.mocked(settings.scrollIntoView)).toHaveBeenCalledTimes(times)
    }

    fireEvent.click(screen.getByRole('button', { name: 'Qadam sozlamasini yopish' }))
    expect(document.activeElement).toBe(step)

    fireEvent.click(screen.getByRole('button', { name: 'Kutish' }))
    expect(document.activeElement).toBe(screen.getByRole('group', { name: 'Kutish' }))
  })

  it('offers only the statuses of the trigger record and clears a foreign one', async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Jarayonni tahrirlash' }))
    fireEvent.click(screen.getByText(/^1\. Status/))
    expect(optionsNextTo('won')).toEqual(['open', 'won', 'lost'])

    const trigger = screen.getAllByRole('combobox').find((node) => node.querySelector('option[value="lead_created"]'))!
    fireEvent.change(trigger, { target: { value: 'application_status_changed' } })
    expect(optionsNextTo('ENROLLED')).toContain('SUBMITTED')
    expect(optionsNextTo('won')).toEqual([])

    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
    await waitFor(() => expect(api.request).toHaveBeenCalled())
    const body = JSON.parse(String(vi.mocked(api.request).mock.calls[0]?.[1]?.body))
    expect(body.nodes[0].config.status).toBeNull()
  })

  it('does not save a form step with broken JSON', async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Yangi jarayon' }))
    fireEvent.change(nameInput(), { target: { value: 'Formali' } })
    fireEvent.click(screen.getByRole('button', { name: "Forma so'rash" }))
    const schema = screen.getByPlaceholderText(/"fields"/)
    fireEvent.change(schema, { target: { value: '{"fields":[' } })
    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/^1-qadam: forma maydonlari/)))
    expect(api.request).not.toHaveBeenCalled()

    fireEvent.change(schema, { target: { value: '{"fields":[]}' } })
    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
    await waitFor(() => expect(api.request).toHaveBeenCalled())
    const body = JSON.parse(String(vi.mocked(api.request).mock.calls[0]?.[1]?.body))
    expect(body.nodes[0].config.formSchema).toEqual({ fields: [] })
  })

  it('picks the assigned employee from the list of eligible owners', async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Yangi jarayon' }))
    fireEvent.change(nameInput(), { target: { value: 'Biriktirish' } })
    fireEvent.click(screen.getByRole('button', { name: 'Xodimga biriktirish' }))
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ members: [{ user: { id: 'user-1', name: 'Aziza', email: null } }] }))
    fireEvent.focus(screen.getByPlaceholderText('Xodimni tanlang'))
    fireEvent.click(await screen.findByRole('button', { name: 'Aziza' }))
    expect(vi.mocked(fetch).mock.lastCall?.[0]).toBe('/api/settings/workspace/members?purpose=deal_owner')

    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
    await waitFor(() => expect(api.request).toHaveBeenCalled())
    const body = JSON.parse(String(vi.mocked(api.request).mock.calls[0]?.[1]?.body))
    expect(body.nodes[0].config).toEqual({ userId: 'user-1', userName: 'Aziza' })
  })

  it('offers only the fields that exist on the trigger record and saves a typed form key', async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Yangi jarayon' }))
    fireEvent.change(nameInput(), { target: { value: 'Shartli' } })
    fireEvent.click(screen.getByRole('button', { name: 'Shart' }))
    expect(optionsNextTo('valueCents')).toEqual(expect.arrayContaining(['status', 'leadSource', 'payload.', 'form.']))

    const trigger = screen.getAllByRole('combobox').find((node) => node.querySelector('option[value="deal_created"]'))!
    fireEvent.change(trigger, { target: { value: 'deadline_approaching' } })
    expect(optionsNextTo('valueCents')).toEqual([])
    expect(optionsNextTo('form.')).toContain('dueDate')

    const field = screen.getAllByRole('combobox').find((node) => node.querySelector('option[value="form."]'))!
    fireEvent.change(field, { target: { value: 'form.' } })
    fireEvent.change(screen.getByLabelText('Kalit nomi'), { target: { value: 'city' } })
    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
    await waitFor(() => expect(api.request).toHaveBeenCalled())
    const body = JSON.parse(String(vi.mocked(api.request).mock.calls[0]?.[1]?.body))
    expect(body.nodes[0].config.field).toBe('form.city')
  })

  it('compares the amount in whole units and stores it in cents', async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Yangi jarayon' }))
    fireEvent.change(nameInput(), { target: { value: 'Katta bitim' } })
    fireEvent.click(screen.getByRole('button', { name: 'Shart' }))
    const select = (option: string) =>
      screen.getAllByRole('combobox').find((node) => node.querySelector(`option[value="${option}"]`))!
    fireEvent.change(select('valueCents'), { target: { value: 'valueCents' } })
    fireEvent.change(select('gt'), { target: { value: 'gt' } })
    fireEvent.change(screen.getByLabelText('Qiymat'), { target: { value: '1500000' } })

    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
    await waitFor(() => expect(api.request).toHaveBeenCalled())
    const body = JSON.parse(String(vi.mocked(api.request).mock.calls[0]?.[1]?.body))
    expect(body.nodes[0].config).toEqual({ field: 'valueCents', operator: 'gt', value: 150_000_000 })
  })

  it('keeps the saved trigger settings when the trigger is not changed', async () => {
    cleanup()
    const trigger = { type: 'deal_stage_changed', config: { stageId: 'stage-1' } }
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ workflows: [{ ...saved, trigger }] })))
    render(<SWRConfig value={{ provider: () => new Map() }}><WorkflowBuilder /></SWRConfig>)
    fireEvent.click(await screen.findByRole('button', { name: 'Jarayonni tahrirlash' }))
    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
    await waitFor(() => expect(api.request).toHaveBeenCalled())
    const body = JSON.parse(String(vi.mocked(api.request).mock.calls[0]?.[1]?.body))
    expect(body.trigger).toEqual(trigger)
  })

  it('saves who gets the task, its type and its due time', async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Yangi jarayon' }))
    fireEvent.change(nameInput(), { target: { value: 'Vazifali' } })
    fireEvent.click(screen.getByRole('button', { name: 'Vazifa yaratish' }))
    const select = (option: string) =>
      screen.getAllByRole('combobox').find((node) => node.querySelector(`option[value="${option}"]`))!
    fireEvent.change(select('org_manager'), { target: { value: 'org_manager' } })
    fireEvent.change(select('meet'), { target: { value: 'meet' } })
    fireEvent.change(screen.getByLabelText(/^Muddat \(soat/), { target: { value: '2' } })

    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
    await waitFor(() => expect(api.request).toHaveBeenCalled())
    const body = JSON.parse(String(vi.mocked(api.request).mock.calls[0]?.[1]?.body))
    expect(body.nodes[0].config).toMatchObject({ targetType: 'org_manager', taskType: 'meet', dueInMinutes: 120 })
  })

  it('hides the actions the role has no permission for', async () => {
    cleanup()
    render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <WorkflowBuilder canCreate={false} canEdit={false} canDelete={false} />
      </SWRConfig>
    )

    expect((await screen.findByRole<HTMLButtonElement>('switch', { name: 'Saqlangan faolligi' })).disabled).toBe(true)
    expect(screen.queryAllByRole('button')).toEqual([])
  })
})
