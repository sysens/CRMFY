import { useEffect, useState, type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SWRConfig } from 'swr'

import { createAutomationRule, describeRuleError } from './api'
import { AutomationRuleForm } from './AutomationRuleForm'
import type { AutomationDraft } from './types'

const { request, fetchWithCsrf } = vi.hoisted(() => ({
  request: vi.fn(),
  fetchWithCsrf: vi.fn(),
}))
vi.mock('@/lib/client/api', () => ({ api: { request } }))
vi.mock('@/lib/client/fetch-with-csrf', () => ({ fetchWithCsrf }))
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

let current: AutomationDraft

function Harness({ initial }: { initial: Partial<AutomationDraft> }) {
  const [draft, setDraft] = useState<AutomationDraft>({
    stage: { id: 'stage-1', name: 'Yangi' },
    name: 'Robot',
    kind: 'rule',
    groupKey: 'new',
    triggerType: 'stage_entry',
    triggerConfigJson: {},
    actionConfigJson: {},
    enabled: true,
    ...initial,
  })
  useEffect(() => {
    current = draft
  }, [draft])
  return (
    <SWRConfig value={{ provider: () => new Map() }}>
      <AutomationRuleForm
        draft={draft}
        stage={draft.stage}
        saving={false}
        onDraftChange={setDraft}
        onCancel={() => undefined}
        onSave={() => undefined}
      />
    </SWRConfig>
  )
}

/** Berilgan variant chiqishini kutib, uni o'z ichiga olgan select'da tanlaydi. */
async function choose(value: string) {
  const select = await waitFor(() => {
    const node = screen.getAllByRole('combobox').find((item) => item.querySelector(`option[value="${value}"]`))
    if (!node) throw new Error(`Variant topilmadi: ${value}`)
    return node
  })
  fireEvent.change(select, { target: { value } })
}

describe('AutomationRuleForm', () => {
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('lets the user type a comma-separated keyword list', () => {
    render(<Harness initial={{ kind: 'trigger', triggerType: 'customer_message_keyword', triggerConfigJson: { keywords: [] } }} />)
    const input = screen.getByLabelText('Kalit so‘zlar') as HTMLInputElement

    fireEvent.change(input, { target: { value: 'narx,' } })
    expect(input.value).toBe('narx,')
    fireEvent.change(input, { target: { value: 'narx, chegirma' } })
    expect(current.triggerConfigJson.keywords).toEqual(['narx', 'chegirma'])
  })

  it('shows and changes the delay of a timed robot in days, hours or minutes', async () => {
    render(<Harness initial={{ triggerType: 'time_based', triggerConfigJson: { stageId: 'stage-1', afterMinutes: 10080 } }} />)
    const input = screen.getByLabelText('Bosqichga o‘tgandan keyin kutish vaqti') as HTMLInputElement
    expect(input.value).toBe('7')

    fireEvent.change(input, { target: { value: '2' } })
    expect(current.triggerConfigJson).toEqual({ stageId: 'stage-1', afterMinutes: 2880 })
    await choose('60')
    expect(current.triggerConfigJson.afterMinutes).toBe(120)
  })

  it('picks a pipeline by name and always sets a stage of the same pipeline', async () => {
    request.mockImplementation(async (url: string) =>
      url.startsWith('/api/pipelines')
        ? { pipelines: [{ id: 'pipe-2', name: 'Takroriy sotuv', stages: [{ id: 'stage-9', name: 'Boshlash' }] }] }
        : { members: [{ userId: 'user-1', user: { id: 'user-1', name: 'Aziza', email: 'a@example.com' }, customRole: null }] }
    )
    render(<Harness initial={{ actionType: 'copy_deal' }} />)

    await choose('pipe-2')
    await choose('user-1')
    expect(current.actionConfigJson).toEqual({ targetPipelineId: 'pipe-2', targetStageId: 'stage-9', ownerId: 'user-1' })
  })

  it('lists the departments for a robot that notifies a department', async () => {
    request.mockImplementation(async (url: string) =>
      url === '/api/org-structure' ? { units: [], flatUnits: [{ id: 'unit-1', name: 'Sotuv' }] } : { members: [] }
    )
    render(<Harness initial={{ actionType: 'send_notification', actionConfigJson: { recipientType: 'org_unit' } }} />)

    await choose('unit-1')
    expect(current.actionConfigJson.orgUnitId).toBe('unit-1')
  })
})

describe('automation rule api', () => {
  it('does not send fields that were left empty', async () => {
    fetchWithCsrf.mockResolvedValueOnce(Response.json({}))
    await createAutomationRule({
      pipelineId: 'pipe-1',
      stageId: 'stage-1',
      name: 'Robot',
      kind: 'rule',
      groupKey: 'new',
      triggerType: 'item_field_changed',
      triggerConfigJson: { field: 'status', from: '' },
      enabled: true,
      actions: [{ type: 'update_variable', configJson: { name: 'x', value: '', ownerId: '' }, order: 0 }],
    })

    const body = JSON.parse(String(fetchWithCsrf.mock.calls[0]?.[1]?.body))
    expect(body.triggerConfigJson).toEqual({ field: 'status' })
    expect(body.actions[0].configJson).toEqual({ name: 'x', value: '' })
  })

  it('names the wrong field instead of a general error', () => {
    expect(
      describeRuleError({ error: 'Validatsiya xatosi', issues: { 'actions.0.configJson.stageId': ['Required'] } }, 'Xato')
    ).toBe('To‘ldirilmagan yoki noto‘g‘ri maydon: Bosqich')
    expect(describeRuleError({ error: 'Missing permission: automations:edit' }, 'Xato')).toBe('Bu amal uchun ruxsatingiz yo‘q')
    expect(describeRuleError({}, 'Xato')).toBe('Xato')
  })
})
