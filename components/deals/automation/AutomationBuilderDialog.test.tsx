import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

import {
  createAutomationRule,
  deleteAutomationRule,
  fetchAutomationRules,
  fetchAutomationTestRuns,
  runAutomationDryTest,
  updateAutomationRule,
} from './api'
import { AutomationBuilderDialog } from './AutomationBuilderDialog'

const { confirmAsync, toastError, toastSuccess, toastWarning } = vi.hoisted(() => ({
  confirmAsync: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
  toastWarning: vi.fn(),
}))
vi.mock('sonner', () => ({ toast: { error: toastError, success: toastSuccess, warning: toastWarning } }))
vi.mock('@/components/ui/confirm-dialog', () => ({ useConfirmDialog: () => ({ confirmAsync }) }))
vi.mock('./api', () => ({
  updateAutomationRule: vi.fn(async () => ({})),
  createAutomationRule: vi.fn(async () => ({})),
  deleteAutomationRule: vi.fn(),
  fetchAutomationCatalog: vi.fn(async () => ({
    groups: [{ key: 'new', title: 'Yangi', description: '' }],
    items: [
      {
        id: 'item-1',
        kind: 'rule',
        groupKey: 'new',
        title: 'Eslatma roboti',
        description: '',
        triggerType: 'stage_entry',
        defaultTriggerConfig: {},
      },
    ],
  })),
  fetchAutomationRules: vi.fn(async () => []),
  fetchAutomationTestRuns: vi.fn(async () => []),
  runAutomationDryTest: vi.fn(),
}))
vi.mock('./AutomationCatalogPanel', () => ({
  AutomationCatalogPanel: ({ items, onSelectItem }: { items: Array<{ id: string; title: string }>; onSelectItem: (item: unknown) => void }) => (
    <>{items.map((item) => <button key={item.id} onClick={() => onSelectItem(item)}>{item.title}</button>)}</>
  ),
}))
vi.mock('./AutomationRuleForm', () => ({
  AutomationRuleForm: ({ hiddenActionCount, stage, onCancel, onDraftChange, onSave }: {
    hiddenActionCount: number
    stage: { name: string }
    onCancel: () => void
    onDraftChange: (update: (draft: Record<string, unknown>) => Record<string, unknown>) => void
    onSave: () => void
  }) => (
    <>
      <button onClick={() => onDraftChange((draft) => ({ ...draft, name: 'Yangi nom' }))}>Nomini o‘zgartirish</button>
      <button onClick={onCancel}>Bekor qilish</button>
      <button onClick={onSave}>Saqlash: {stage.name}</button>
      <p>Yashirin: {hiddenActionCount}</p>
    </>
  ),
}))

const rule = {
  id: 'rule-1',
  name: 'SMS robot',
  kind: 'rule',
  groupKey: null,
  stageId: 'stage-2',
  triggerType: 'stage_entry',
  triggerConfigJson: { stageId: 'stage-2' },
  enabled: true,
  actions: [
    { id: 'a1', type: 'send_sms', configJson: { body: 'Salom' }, order: 0 },
    { id: 'a2', type: 'add_tag', configJson: { tag: 'vip' }, order: 1 },
  ],
}

// Boardlar har renderda yangi massiv beradi
const dialog = (open = true) => (
  <AutomationBuilderDialog
    open={open}
    pipelineId="pipe-1"
    stages={[{ id: 'stage-1', name: 'Yangi bosqich' }, { id: 'stage-2', name: 'Shartnoma' }]}
    onOpenChange={() => undefined}
  />
)

describe('AutomationBuilderDialog', () => {
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('loads the rules again, behind the loader, each time it is reopened', async () => {
    vi.mocked(fetchAutomationRules).mockResolvedValueOnce([rule] as never)
    const { rerender } = render(dialog())
    await screen.findByText('SMS robot')

    rerender(dialog(false))
    rerender(dialog())
    expect(screen.queryByText('SMS robot')).toBeNull()
    await screen.findAllByText('Robot yoki trigger')
    expect(fetchAutomationRules).toHaveBeenCalledTimes(2)
  })

  it('edits an existing robot and keeps the actions the form does not show', async () => {
    vi.mocked(fetchAutomationRules).mockResolvedValueOnce([rule] as never)
    render(dialog())
    fireEvent.click(await screen.findByLabelText('Tahrirlash'))
    fireEvent.click(await screen.findByText('Nomini o‘zgartirish'))
    expect(screen.getByText('Yashirin: 1')).toBeTruthy()
    fireEvent.click(screen.getByText('Saqlash: Shartnoma'))

    await waitFor(() =>
      expect(updateAutomationRule).toHaveBeenCalledWith('rule-1', {
        name: 'Yangi nom',
        enabled: true,
        triggerType: 'stage_entry',
        triggerConfigJson: { stageId: 'stage-2' },
        actions: [
          { type: 'send_sms', configJson: { body: 'Salom' }, order: 0 },
          { type: 'add_tag', configJson: { tag: 'vip' }, order: 1 },
        ],
      })
    )
    expect(createAutomationRule).not.toHaveBeenCalled()
  })

  it.each([
    ['Escape', () => fireEvent.keyDown(screen.getByText('Bekor qilish'), { key: 'Escape' })],
    ['the cancel button', () => fireEvent.click(screen.getByText('Bekor qilish'))],
  ])('asks before %s throws away the changes of a robot', async (_way, close) => {
    vi.mocked(fetchAutomationRules).mockResolvedValueOnce([rule] as never)
    render(dialog())
    fireEvent.click(await screen.findByLabelText('Tahrirlash'))
    await screen.findByText('Saqlash: Shartnoma')
    close()
    await waitFor(() => expect(screen.queryByText('Saqlash: Shartnoma')).toBeNull())
    expect(confirmAsync).not.toHaveBeenCalled()

    fireEvent.click(screen.getByLabelText('Tahrirlash'))
    fireEvent.click(await screen.findByText('Nomini o‘zgartirish'))
    confirmAsync.mockResolvedValueOnce(false)
    close()
    await waitFor(() => expect(confirmAsync).toHaveBeenCalledTimes(1))
    expect(screen.getByText('Saqlash: Shartnoma')).toBeTruthy()

    confirmAsync.mockResolvedValueOnce(true)
    close()
    await waitFor(() => expect(screen.queryByText('Saqlash: Shartnoma')).toBeNull())
  })

  it('keeps every action of a trigger rule, whose form shows none of them', async () => {
    vi.mocked(fetchAutomationRules).mockResolvedValueOnce([{ ...rule, kind: 'trigger' }] as never)
    render(dialog())
    fireEvent.click(await screen.findByLabelText('Tahrirlash'))
    fireEvent.click(await screen.findByText('Saqlash: Shartnoma'))

    await waitFor(() =>
      expect(updateAutomationRule).toHaveBeenCalledWith(
        'rule-1',
        expect.objectContaining({ actions: rule.actions.map(({ type, configJson, order }) => ({ type, configJson, order })) })
      )
    )
  })

  it('hides the actions the role has no permission for', async () => {
    vi.mocked(fetchAutomationRules).mockResolvedValue([rule] as never)
    const stages = [{ id: 'stage-2', name: 'Shartnoma' }]
    const { rerender } = render(
      <AutomationBuilderDialog open pipelineId="pipe-1" stages={stages} onOpenChange={() => undefined} canDelete={false} />
    )
    expect(await screen.findByLabelText('Tahrirlash')).toBeTruthy()
    expect(screen.queryByLabelText('O‘chirish')).toBeNull()

    rerender(
      <AutomationBuilderDialog open pipelineId="pipe-1" stages={stages} onOpenChange={() => undefined} canCreate={false} canEdit={false} canDelete={false} />
    )
    expect((await screen.findByRole<HTMLButtonElement>('switch')).disabled).toBe(true)
    expect(screen.queryByLabelText('Tahrirlash')).toBeNull()
    expect(screen.queryByRole('button', { name: /Robot yoki trigger|Katalog/ })).toBeNull()
    vi.mocked(fetchAutomationRules).mockResolvedValue([])
  })

  it('shows the catalog title instead of internal codes on a robot card', async () => {
    vi.mocked(fetchAutomationRules).mockResolvedValueOnce([
      { ...rule, name: null, actions: [] },
      // Sozlamalarda yaratilgan qoida: bu amal katalogda yo'q
      { ...rule, id: 'rule-2', name: null, actions: [rule.actions[1]] },
    ] as never)
    render(dialog())

    expect(await screen.findByLabelText('Faol: Eslatma roboti')).toBeTruthy()
    expect(screen.getByLabelText("Faol: Teg qo'shish")).toBeTruthy()
    expect(screen.queryByText(/stage_entry|add_tag/)).toBeNull()
  })

  it('opens an unnamed rule from Settings with its hidden recipient as a selected employee', async () => {
    vi.mocked(fetchAutomationRules).mockResolvedValueOnce([
      {
        ...rule,
        name: null,
        actions: [{ id: 'a1', type: 'send_notification', configJson: { title: 'T', message: 'M', recipientId: 'user-1' }, order: 0 }],
      },
    ] as never)
    render(dialog())
    fireEvent.click(await screen.findByLabelText('Tahrirlash'))
    fireEvent.click(await screen.findByText('Saqlash: Shartnoma'))

    await waitFor(() =>
      expect(updateAutomationRule).toHaveBeenCalledWith(
        'rule-1',
        expect.objectContaining({
          name: 'Bildirishnoma yuborish',
          actions: [
            {
              type: 'send_notification',
              configJson: { title: 'T', message: 'M', recipientType: 'specific_users', recipientUserIds: ['user-1'] },
              order: 0,
            },
          ],
        })
      )
    )
  })

  it('pauses a robot and asks before deleting it', async () => {
    vi.mocked(fetchAutomationRules).mockResolvedValueOnce([rule] as never)
    render(dialog())
    fireEvent.click(await screen.findByRole('switch', { name: 'Faol: SMS robot' }))
    await waitFor(() => expect(updateAutomationRule).toHaveBeenCalledWith('rule-1', { enabled: false }))
    await waitFor(() => expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false'))

    confirmAsync.mockResolvedValueOnce(false)
    fireEvent.click(screen.getByLabelText('O‘chirish'))
    await waitFor(() => expect(confirmAsync).toHaveBeenCalled())
    expect(deleteAutomationRule).not.toHaveBeenCalled()

    confirmAsync.mockResolvedValueOnce(true)
    fireEvent.click(screen.getByLabelText('O‘chirish'))
    await waitFor(() => expect(deleteAutomationRule).toHaveBeenCalledWith('rule-1'))
  })

  it('reports a failed dry run as an error', async () => {
    vi.mocked(fetchAutomationRules).mockResolvedValueOnce([rule] as never)
    vi.mocked(runAutomationDryTest).mockResolvedValueOnce({ id: 'run-1', status: 'failed', steps: [] } as never)
    render(dialog())
    fireEvent.click(await screen.findByLabelText('Test rejimi'))
    await waitFor(() => expect(toastError).toHaveBeenCalled())
    expect(toastSuccess).not.toHaveBeenCalled()
  })

  it('tells why a robot would not work now', async () => {
    vi.mocked(fetchAutomationRules).mockResolvedValueOnce([rule] as never)
    vi.mocked(runAutomationDryTest).mockResolvedValueOnce({
      id: 'run-1',
      ruleId: 'rule-1',
      status: 'skipped',
      steps: [{ id: 's1', actionType: 'send_sms', status: 'skipped', error: 'SMS provayder ulanmagan' }],
    } as never)
    render(dialog())
    fireEvent.click(await screen.findByLabelText('Test rejimi'))
    await waitFor(() => expect(toastWarning).toHaveBeenCalledWith(expect.stringContaining('SMS provayder ulanmagan')))
    expect(toastSuccess).not.toHaveBeenCalled()
  })

  it('lists the robots in the order they run and logs only the tests of this pipeline', async () => {
    vi.mocked(fetchAutomationRules).mockResolvedValueOnce([
      { ...rule, id: 'rule-2', name: 'Keyingi robot', sortOrder: 0, createdAt: '2026-05-02T10:00:00.000Z' },
      { ...rule, sortOrder: 0, createdAt: '2026-05-01T10:00:00.000Z' },
    ] as never)
    const run = { mode: 'dry_run', status: 'completed', startedAt: '2026-05-03T10:00:00.000Z', steps: [] }
    vi.mocked(fetchAutomationTestRuns).mockResolvedValueOnce([
      { ...run, id: 'run-1', ruleId: 'rule-1' },
      { ...run, id: 'run-2', ruleId: 'other-pipeline-rule' },
    ] as never)
    render(dialog())

    expect((await screen.findAllByRole('switch')).map((item) => item.getAttribute('aria-label'))).toEqual([
      'Faol: SMS robot',
      'Faol: Keyingi robot',
    ])
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Test loglar' }), { button: 0 })
    expect(await screen.findByText('SMS robot · Shartnoma')).toBeTruthy()
    expect(screen.getAllByText('0 ta qadam')).toHaveLength(1)
  })

  it('keeps the chosen stage when the board re-renders while a robot is being configured', async () => {
    const { rerender } = render(dialog())
    fireEvent.click((await screen.findAllByText('Robot yoki trigger'))[1])
    fireEvent.click(await screen.findByText('Eslatma roboti'))
    await screen.findByText('Saqlash: Shartnoma')

    rerender(dialog())

    expect(fetchAutomationRules).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByText('Saqlash: Shartnoma'))
    await waitFor(() =>
      expect(createAutomationRule).toHaveBeenCalledWith(
        expect.objectContaining({ stageId: 'stage-2', triggerConfigJson: { stageId: 'stage-2' } })
      )
    )
  })
})
