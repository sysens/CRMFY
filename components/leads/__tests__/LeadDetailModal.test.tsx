import type { ReactNode } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/client/api'
import { LeadDetailModal } from '../LeadDetailModal'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
const mocks = vi.hoisted(() => ({
  modules: { education: false },
  toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() },
  confirmAsync: vi.fn(),
}))
vi.mock('sonner', () => ({ toast: mocks.toast }))
vi.mock('@/lib/client/hooks/use-workspace-settings', () => ({
  useWorkspaceSettings: () => ({ isEnabled: () => mocks.modules.education }),
}))
vi.mock('@/components/ui/confirm-dialog', () => ({ useConfirmDialog: () => ({ confirmAsync: mocks.confirmAsync }) }))
vi.mock('../LeadDetailSidePanels', () => ({
  LeadDetailSidePanels: ({ notes, newNote, onNewNoteChange, onMentionMemberChange, onAddNote, tasks, canCompleteTask, onToggleTask, onNewTaskChange, onTaskDueAtChange, onAddTask }: {
    notes: Array<{ id: string; body: string; author?: { name: string | null } }>
    newNote: string
    onNewNoteChange: (value: string) => void
    onMentionMemberChange: (member: { id: string; name: string | null }) => void
    onAddNote: () => Promise<void>
    tasks: Array<{ id: string; title: string; isDone: boolean }>
    canCompleteTask: (task: object) => boolean
    onToggleTask: (task: object) => Promise<void>
    onNewTaskChange: (value: string) => void
    onTaskDueAtChange: (value: string) => void
    onAddTask: () => Promise<void>
  }) => (
    <>
      {tasks.map((task) => (
        <button key={task.id} disabled={!canCompleteTask(task)} onClick={() => void onToggleTask(task)}>
          {`${task.title}: ${task.isDone ? 'bajarilgan' : 'ochiq'}`}
        </button>
      ))}
      <input aria-label="Yangi vazifa" onChange={(event) => onNewTaskChange(event.target.value)} />
      <input aria-label="Vazifa muddati" onChange={(event) => onTaskDueAtChange(event.target.value)} />
      <button onClick={() => void onAddTask()}>Vazifa yuborish</button>
      <ul>{notes.map((note) => <li key={note.id}>{`${note.author?.name}: ${note.body}`}</li>)}</ul>
      <input aria-label="Yangi eslatma" value={newNote} onChange={(event) => onNewNoteChange(event.target.value)} />
      <button onClick={() => onMentionMemberChange({ id: 'u-1', name: 'Vali Karimov' })}>Xodimni belgilash</button>
      <button onClick={() => void onAddNote()}>Eslatma yuborish</button>
    </>
  ),
}))
vi.mock('@/components/ui/select', () => ({
  Select: ({ value, onValueChange, children }: { value?: string; onValueChange: (value: string) => void; children: ReactNode }) => (
    <select value={value ?? ''} onChange={(event) => onValueChange(event.target.value)}>{children}</select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: ReactNode }) => <>{children}</>,
  SelectItem: ({ value, children }: { value: string; children: ReactNode }) => <option value={value}>{children}</option>,
}))

const stored = (fieldId: string, valueString: string) => ({
  fieldId, valueString, valueNumber: null, valueBool: null, valueDate: null, valueJson: null,
})
const lead = {
  id: 'lead-1',
  title: 'Olim',
  firstName: 'Olim',
  lastName: 'Karimov',
  status: 'NEW',
  serviceTypeId: 'type-visa',
  customFields: [stored('field-visa', 'Turizm'), stored('field-general', 'Eski qiymat')],
}
const definition = (id: string, label: string) => ({ id, key: id, label, type: 'text', entityType: 'lead', required: true })
const definitions: Record<string, unknown[]> = {
  visa: [definition('field-visa', 'Viza turi'), { ...definition('field-empty', 'Bo‘sh maydon'), required: false }],
  general: [definition('field-general', 'Umumiy maydon')],
}
const adminPermissions = { leads: { edit: true, delete: true, delete_all: true }, deals: { create: true } }
/** Lid, ruxsatlar va joriy foydalanuvchi; qolgan so'rovlar bo'sh javob oladi */
const respond = (url: string, overrides: Record<string, unknown> = {}) =>
  Response.json({
    '/api/leads/lead-1': lead,
    '/api/me/permissions': { permissions: adminPermissions },
    '/api/me': { user: { id: 'u-1' } },
    ...overrides,
  }[url] ?? {})

describe('LeadDetailModal', () => {
  const request = vi.spyOn(api, 'request')
  const savedFields = () =>
    request.mock.calls
      .filter(([, init]) => init?.method === 'PATCH')
      .map(([, init]) => JSON.parse(String(init?.body)).customFields)

  beforeEach(async () => {
    request.mockReset().mockImplementation((async (url: string) => {
      if (url.startsWith('/api/service-types')) {
        return { serviceTypes: [{ id: 'type-general', key: 'general', name: 'Umumiy' }, { id: 'type-visa', key: 'visa', name: 'Viza' }] }
      }
      if (url.startsWith('/api/custom-fields/definitions')) {
        return { definitions: definitions[new URL(url, 'http://localhost').searchParams.get('serviceTypeKey') ?? ''] }
      }
      if (url.startsWith('/api/leads/stages')) return { stages: [{ id: 'NEW', name: 'Yangi', color: '#000' }] }
      return lead
    }) as never)
    mocks.modules.education = false
    mocks.confirmAsync.mockReset()
    Object.values(mocks.toast).forEach((fn) => fn.mockClear())
    vi.stubGlobal('fetch', vi.fn(async (url: string) => respond(url)))
    render(<LeadDetailModal leadId="lead-1" onClose={vi.fn()} onUpdated={vi.fn()} />)
    await screen.findByText('Viza turi')
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('shows robot comments among the notes, newest first', async () => {
    cleanup()
    const note = (id: string, createdAt: string) => ({ id, body: id, createdAt, author: { name: 'Dilnoza' } })
    const event = (id: string, type: string, payloadJson: object) => ({ id, type, createdAt: '2026-05-02T10:00:00.000Z', payloadJson })
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/api/leads/lead-1') {
        return Response.json({ ...lead, notes: [note('yangi', '2026-05-03T10:00:00.000Z'), note('eski', '2026-05-01T10:00:00.000Z')] })
      }
      if (!url.startsWith('/api/leads/lead-1/timeline')) return Response.json({})
      return Response.json({
        events: [
          event('event-1', 'automation.comment_added', { comment: 'Qayta bog‘laning' }),
          event('event-2', 'lead.created', {}),
          event('event-3', 'automation.sms_failed', { ruleId: 'rule-1', reason: 'sms_provider_not_configured' }),
        ],
      })
    }))
    render(<LeadDetailModal leadId="lead-1" onClose={vi.fn()} onUpdated={vi.fn()} />)

    const robotComment = await screen.findByText('Robot: Qayta bog‘laning')
    expect(Array.from(robotComment.parentElement?.children ?? []).map((item) => item.textContent)).toEqual([
      'Dilnoza: yangi',
      'Robot: Qayta bog‘laning',
      'Tizim: Robot SMS yubora olmadi. Sabab: SMS provayder ulanmagan',
      'Dilnoza: eski',
    ])
  })

  it('shows the message and extra fields the client sent through a webform', async () => {
    cleanup()
    const payload = { name: 'Olim', phone: '+998901234567', message: 'Ertaga qo‘ng‘iroq qiling', shahar: 'Buxoro', _redirect: 'https://shop.uz' }
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      Response.json(
        url === '/api/leads/lead-1'
          ? lead
          : url.startsWith('/api/leads/lead-1/timeline')
            ? { events: [{ id: 'event-1', type: 'webform_submission', createdAt: '2026-05-02T10:00:00.000Z', payloadJson: { payload } }] }
            : {}
      )
    ))
    render(<LeadDetailModal leadId="lead-1" onClose={vi.fn()} onUpdated={vi.fn()} />)

    const message = await screen.findByText('Ertaga qo‘ng‘iroq qiling')
    expect(message.previousElementSibling?.textContent).toBe('Xabar')
    expect(screen.getByText('Buxoro')).toBeTruthy()
    expect(screen.queryByText('https://shop.uz')).toBeNull()
  })

  it('shows every form answer that is not already visible on the lead', async () => {
    cleanup()
    const payload = {
      name: 'Olim',
      familya: 'Karimov',
      phone: '90 123 45 67',
      whatsapp: '+7 999 123 45 67',
      email: 'olim@gmail',
      field_3: 'Magistratura',
      'field-visa': 'Turizm',
      'field-empty': 'Saqlanmagan javob',
    }
    const fieldLabels = { field_3: 'Ta’lim darajasi' }
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      url.startsWith('/api/leads/lead-1/timeline')
        ? Response.json({ events: [{ id: 'event-1', type: 'webform_submission', createdAt: '2026-05-02T10:00:00.000Z', payloadJson: { payload, fieldLabels } }] })
        : respond(url, { '/api/leads/lead-1': { ...lead, phone: '+998901234567' } })
    ))
    render(<LeadDetailModal leadId="lead-1" onClose={vi.fn()} onUpdated={vi.fn()} />)

    const block = (await screen.findByText("Forma ma'lumotlari")).nextElementSibling
    await screen.findByText('Bo‘sh maydon')
    await waitFor(() => expect(Array.from(block?.children ?? []).map((item) => item.textContent)).toEqual([
      'whatsapp+7 999 123 45 67',
      'emailolim@gmail',
      'Ta’lim darajasiMagistratura',
      'field-emptySaqlanmagan javob',
    ]))
  })

  it('shows an icon that matches the contact detail in the header and names every field', async () => {
    for (const [details, text, icon] of [
      [{ phone: '+998901234567' }, '+998901234567', 'lucide-phone'],
      [{ phone: '+998901234567', email: 'olim@shop.uz' }, 'olim@shop.uz', 'lucide-mail'],
      [{}, 'Kontakt kiritilmagan', 'lucide-user-round'],
    ] as const) {
      cleanup()
      vi.stubGlobal('fetch', vi.fn(async (url: string) => respond(url, { '/api/leads/lead-1': { ...lead, ...details } })))
      render(<LeadDetailModal leadId="lead-1" onClose={vi.fn()} onUpdated={vi.fn()} />)
      const label = await screen.findByText(text)
      expect(label.parentElement?.querySelector('svg')?.classList.contains(icon)).toBe(true)
    }
    expect((await screen.findByLabelText('Viza turi') as HTMLInputElement).value).toBe('Turizm')
    expect([...document.querySelectorAll('label')].filter((item) => !item.htmlFor)).toEqual([])
  })

  it('saves only the changed fields of the selected service type', async () => {
    fireEvent.change(screen.getByLabelText('Viza turi'), { target: { value: 'Ish' } })
    fireEvent.click(await screen.findByText('Saqlash'))

    await waitFor(() => expect(savedFields()).toEqual([[{ fieldId: 'field-visa', value: 'Ish' }]]))
  })

  it('keeps stored values when the service type is switched away and back', async () => {
    fireEvent.change(screen.getByDisplayValue('Viza'), { target: { value: 'type-general' } })
    await screen.findByText('Umumiy maydon')
    expect(screen.queryByText('Viza turi')).toBeNull()
    fireEvent.change(screen.getByDisplayValue('Umumiy'), { target: { value: 'type-visa' } })
    expect((await screen.findByLabelText<HTMLInputElement>('Viza turi')).value).toBe('Turizm')
    fireEvent.click(await screen.findByText('Saqlash'))

    await waitFor(() => expect(savedFields()).toEqual([undefined]))
  })

  it('shows the general fields of a lead without a service type that loads after the service types', async () => {
    cleanup()
    request.mockClear()
    let respondWithLead = () => {}
    const leadRequested = new Promise<void>((resolve) => { respondWithLead = resolve })
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url !== '/api/leads/lead-1') return Response.json({})
      await leadRequested
      return Response.json({ ...lead, serviceTypeId: null })
    }))
    render(<LeadDetailModal leadId="lead-1" onClose={vi.fn()} onUpdated={vi.fn()} />)
    await waitFor(() => expect(request).toHaveBeenCalledWith(expect.stringContaining('serviceTypeKey=general')))
    respondWithLead()

    expect(await screen.findByText('Umumiy maydon')).toBeTruthy()
  })

  const reopen = async (overrides: Record<string, unknown> = {}, onClose = vi.fn()) => {
    cleanup()
    vi.stubGlobal('fetch', vi.fn(async (url: string) => respond(url, overrides)))
    render(<LeadDetailModal leadId="lead-1" onClose={onClose} onUpdated={vi.fn()} pipelineId="p-1" />)
    await screen.findAllByText('Mas\'ul belgilanmagan')
    return onClose
  }
  const answer = (path: string, reply: () => unknown) => {
    const base = request.getMockImplementation()!
    request.mockImplementation((async (url: string, init?: RequestInit) =>
      url.startsWith(path) ? reply() : base(url, init)) as never)
  }
  const savedBody = () => {
    const call = request.mock.calls.find(([, init]) => init?.method === 'PATCH')
    return call ? JSON.parse(String(call[1]?.body)) : null
  }

  it('shows the board column of a semantic status and sends the status only when it changes', async () => {
    answer('/api/leads/stages', () => ({
      stages: [{ id: 'stage_new', name: 'Yangi', color: '#000' }, { id: 'stage_call', name: 'Aloqada', color: '#000' }],
      statusColumns: { NEW: 'stage_new' },
    }))
    await reopen()

    const stage = await screen.findByDisplayValue('Yangi')
    expect(screen.queryByText('NEW')).toBeNull()
    fireEvent.change(stage, { target: { value: 'stage_call' } })
    fireEvent.change(stage, { target: { value: 'stage_new' } })
    fireEvent.click(await screen.findByText('Saqlash'))
    await waitFor(() => expect(savedBody()).not.toBeNull())
    expect(savedBody()).not.toHaveProperty('status')
    // Bu oynada tahrirlanmaydigan email ham yuborilmaydi
    expect(savedBody()).not.toHaveProperty('email')

    request.mock.calls.length = 0
    fireEvent.change(stage, { target: { value: 'stage_call' } })
    await waitFor(() => expect((screen.getByText('Saqlash') as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getByText('Saqlash'))
    await waitFor(() => expect(savedBody()?.status).toBe('stage_call'))
  })

  it('uses the own pipeline of a lead that is opened by link while another pipeline is active', async () => {
    cleanup()
    vi.stubGlobal('fetch', vi.fn(async (url: string) => respond(url, { '/api/leads/lead-1': { ...lead, status: 'b_call' } })))
    answer('/api/leads/stages?pipelineId=pipe-b', () => ({ stages: [{ id: 'b_call', name: 'Aloqada', color: '#000' }] }))
    render(
      <LeadDetailModal
        leadId="lead-1"
        onClose={vi.fn()}
        onUpdated={vi.fn()}
        pipelineId="pipe-a"
        leadPipelines={[
          { id: 'pipe-a', name: 'A', stages: [{ id: 'a_new', name: 'Yangi' }] },
          { id: 'pipe-b', name: 'B', stages: [{ id: 'b_call', name: 'Aloqada' }] },
        ]}
      />
    )

    expect(await screen.findByDisplayValue('Aloqada')).toBeTruthy()
    expect(screen.queryByText('b_call')).toBeNull()
    fireEvent.click(await screen.findByText('Saqlash'))
    await waitFor(() => expect(savedBody()?.pipelineId).toBe('pipe-b'))
  })

  it('keeps the education choice when the service types cannot be loaded', async () => {
    mocks.modules.education = true
    answer('/api/service-types', () => { throw new Error('Tarmoq xatosi') })
    await reopen({ '/api/leads/lead-1': { ...lead, universityId: 'uni-1' } })
    await screen.findByText('Umumiy maydon')
    fireEvent.click(await screen.findByText('Saqlash'))

    await waitFor(() => expect(savedBody()).not.toBeNull())
    for (const field of ['universityId', 'facultyId', 'programId']) expect(savedBody()).not.toHaveProperty(field)
  })

  it('uses the own service type of the lead when the list cannot be loaded', async () => {
    mocks.modules.education = true
    answer('/api/service-types', () => { throw new Error('Tarmoq xatosi') })
    await reopen({
      '/api/leads/lead-1': {
        ...lead,
        serviceTypeId: 'type-uni',
        serviceType: { id: 'type-uni', key: 'university', name: 'Universitet' },
        universityId: 'uni-1',
      },
    })
    await waitFor(() => expect(request).toHaveBeenCalledWith(expect.stringContaining('serviceTypeKey=university')))
    fireEvent.click(await screen.findByText('Saqlash'))

    await waitFor(() => expect(savedBody()).not.toBeNull())
    expect(savedBody()).toEqual({ pipelineId: 'p-1' })
  })

  it('shows and keeps the saved service type of a lead after its module was switched off', async () => {
    answer('/api/service-types', () => ({ serviceTypes: [{ id: 'type-general', key: 'general', name: 'Umumiy' }] }))
    await reopen({
      '/api/leads/lead-1': { ...lead, serviceTypeId: 'type-visa', serviceType: { id: 'type-visa', key: 'visa', name: 'Viza' } },
    })
    const save = await screen.findByText('Saqlash')
    await waitFor(() => expect(document.querySelector('option[value="type-general"]')).not.toBeNull())
    expect(screen.getByDisplayValue('Viza')).toBeTruthy()
    fireEvent.click(save)
    await waitFor(() => expect(savedBody()).not.toBeNull())
    expect(savedBody()).not.toHaveProperty('serviceTypeId')
  })

  it('keeps the saved faculty and program of a lead and shows the loader again for another lead', async () => {
    cleanup()
    mocks.modules.education = true
    answer('/api/universities/uni-1', () => ({
      university: {
        id: 'uni-1',
        name: 'TDTU',
        faculties: [{ id: 'f-1', name: 'Mexanika' }],
        programs: [{ id: 'pr-1', name: 'Avtomobil', facultyId: 'f-1', degree: 'Magistr' }],
      },
    }))
    const uniLead = {
      ...lead,
      serviceTypeId: 'type-uni',
      serviceType: { id: 'type-uni', key: 'university', name: 'Universitet' },
      universityId: 'uni-1',
      facultyId: 'f-1',
      programId: 'pr-1',
    }
    answer('/api/service-types', () => ({ serviceTypes: [uniLead.serviceType] }))
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      respond(url, { '/api/leads/lead-1': uniLead, '/api/leads/lead-2': { ...lead, id: 'lead-2' } })))
    const props = { onClose: vi.fn(), onUpdated: vi.fn() }
    const { rerender } = render(<LeadDetailModal leadId="lead-1" {...props} />)

    expect(await screen.findByDisplayValue('Magistr')).toBeTruthy()
    fireEvent.click(await screen.findByText('Saqlash'))
    await waitFor(() => expect(savedBody()).toEqual({ pipelineId: null }))
    expect(vi.mocked(fetch).mock.calls.filter(([url]) => url === '/api/leads/lead-1')).toHaveLength(1)

    await waitFor(() => expect((screen.getByText('Saqlash') as HTMLButtonElement).disabled).toBe(false))
    rerender(<LeadDetailModal leadId="lead-2" {...props} />)
    expect(screen.queryByText('Saqlash')).toBeNull()
    expect(await screen.findByText('Saqlash')).toBeTruthy()
  })

  it('shows only the actions the role may do', async () => {
    const permissions = { leads: { edit: true, delete: true }, deals: { create: false } }
    await reopen({ '/api/me/permissions': { permissions } })
    await screen.findByText('Saqlash')
    expect(screen.queryByText("Bitimga o'tkazish")).toBeNull()
    // delete_all bo'lmasa faqat o'z lidi o'chiriladi
    expect(screen.queryByText("Lidni o'chirish")).toBeNull()

    cleanup()
    vi.stubGlobal('fetch', vi.fn(async (url: string) => respond(url, {
      '/api/me/permissions': { permissions },
      '/api/leads/lead-1': { ...lead, owner: { id: 'u-1', name: 'Men', email: null } },
    })))
    render(<LeadDetailModal leadId="lead-1" onClose={vi.fn()} onUpdated={vi.fn()} />)
    expect(await screen.findByText("Lidni o'chirish")).toBeTruthy()
    expect(screen.getByText('Saqlash')).toBeTruthy()

    // Birovning lidi edit_all'siz faqat o'qiladi: server saqlash va konvertatsiyani 403 bilan rad etadi
    cleanup()
    vi.stubGlobal('fetch', vi.fn(async (url: string) => respond(url, {
      '/api/me/permissions': { permissions: { ...permissions, deals: { create: true } } },
      '/api/leads/lead-1': { ...lead, owner: { id: 'u-2', name: 'Hamkasb', email: null } },
    })))
    render(<LeadDetailModal leadId="lead-1" onClose={vi.fn()} onUpdated={vi.fn()} />)
    await screen.findAllByText('Hamkasb')
    await screen.findByText('Viza turi')
    expect(screen.queryByText('Saqlash')).toBeNull()
    expect(screen.queryByText("Bitimga o'tkazish")).toBeNull()
    // Saqlab bo'lmaydigan maydonga yozdirilmaydi
    expect(['Ism', 'Familiya', 'Telefon'].map((label) => screen.getByLabelText<HTMLInputElement>(label).readOnly)).toEqual([true, true, true])
    expect(screen.getByLabelText<HTMLInputElement>(/^Viza turi/).disabled).toBe(true)
  })

  it('reassigns the lead only for a manager, and only when another employee is chosen', async () => {
    await reopen()
    await screen.findByText('Saqlash')
    expect(screen.queryByText("Mas'ul xodim")).toBeNull()

    cleanup()
    const permissions = { leads: { edit: true, edit_all: true }, deals: { create: false } }
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      url.startsWith('/api/settings/workspace/members')
        ? Response.json({ members: [{ user: { id: 'u-3', name: 'Yangi xodim', email: null } }] })
        : respond(url, {
            '/api/me/permissions': { permissions },
            '/api/leads/lead-1': { ...lead, owner: { id: 'u-2', name: 'Hamkasb', email: null } },
          })
    ))
    render(<LeadDetailModal leadId="lead-1" onClose={vi.fn()} onUpdated={vi.fn()} />)
    fireEvent.focus(await screen.findByDisplayValue('Hamkasb'))
    fireEvent.click(await screen.findByText('Yangi xodim'))
    expect(fetch).toHaveBeenCalledWith('/api/settings/workspace/members?purpose=lead_owner', expect.anything())
    fireEvent.click(screen.getByText('Saqlash'))
    await waitFor(() => expect(savedBody()?.ownerId).toBe('u-3'))

    cleanup()
    request.mock.calls.length = 0
    render(<LeadDetailModal leadId="lead-1" onClose={vi.fn()} onUpdated={vi.fn()} />)
    await screen.findByDisplayValue('Hamkasb')
    fireEvent.click(screen.getByText('Saqlash'))
    await waitFor(() => expect(savedBody()).not.toBeNull())
    expect(savedBody()).not.toHaveProperty('ownerId')
  })

  it('shows the data of the client when the lead has none, without copying it into the lead', async () => {
    const contact = { name: 'Vali Aliyev', phone: '+998901112233', email: 'vali@example.com', identities: [] }
    await reopen({ '/api/leads/lead-1': { ...lead, title: 'Yangi suhbat', firstName: null, lastName: null, contact } })

    expect(await screen.findByPlaceholderText('Mijozda: Vali Aliyev')).toBeTruthy()
    expect(screen.getByText('vali@example.com')).toBeTruthy()
    expect(screen.getByPlaceholderText('Mijozda: +998901112233')).toBeTruthy()
    fireEvent.click(screen.getByText('Saqlash'))
    await waitFor(() => expect(savedBody()).not.toBeNull())
    expect(savedBody()).toEqual({ pipelineId: 'p-1' })
  })

  it('sends only the changed fields, and both parts of a name that is stored as one text', async () => {
    await reopen({ '/api/leads/lead-1': { ...lead, phone: '+998901112233' } })
    fireEvent.change(await screen.findByLabelText('Familiya'), { target: { value: '' } })
    fireEvent.click(screen.getByText('Saqlash'))
    await waitFor(() => expect(savedBody()).toEqual({ lastName: null, pipelineId: 'p-1' }))

    request.mock.calls.length = 0
    await reopen({ '/api/leads/lead-1': { ...lead, firstName: null, lastName: null, name: 'Olim Karimov' } })
    fireEvent.change(await screen.findByLabelText('Familiya'), { target: { value: 'Valiyev' } })
    fireEvent.click(screen.getByText('Saqlash'))
    await waitFor(() => expect(savedBody()).toEqual({ firstName: 'Olim', lastName: 'Valiyev', pipelineId: 'p-1' }))
  })

  it('asks before closing only when something was changed', async () => {
    const onClose = await reopen()
    fireEvent.click(screen.getByLabelText('Yopish'))
    expect(mocks.confirmAsync).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledTimes(1)

    fireEvent.change(screen.getByLabelText('Ism'), { target: { value: 'Vali' } })
    mocks.confirmAsync.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    fireEvent.click(screen.getByLabelText('Yopish'))
    await waitFor(() => expect(mocks.confirmAsync).toHaveBeenCalledTimes(1))
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByLabelText('Yopish'))
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(2))
  })

  it('shows the changes of a colleague at once but keeps unsaved edits', async () => {
    cleanup()
    let current: Record<string, unknown> = { ...lead, phone: '+998901112233' }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => respond(url, { '/api/leads/lead-1': current })))
    const props = { leadId: 'lead-1', onClose: vi.fn(), onUpdated: vi.fn(), pipelineId: 'p-1' }
    const { rerender } = render(<LeadDetailModal {...props} changeCount={3} />)
    const phone = await screen.findByLabelText<HTMLInputElement>('Telefon')
    await screen.findByText('Saqlash')

    current = { ...current, phone: '+998900000001' }
    rerender(<LeadDetailModal {...props} changeCount={4} />)
    await waitFor(() => expect(phone.value).toBe('+998900000001'))

    fireEvent.change(screen.getByLabelText('Ism'), { target: { value: 'Vali' } })
    const note = { id: 'n-1', body: 'Hamkasb yozdi', createdAt: '2026-05-01T10:00:00.000Z', author: { name: 'Dilnoza' } }
    current = { ...current, phone: '+998900000002', notes: [note] }
    rerender(<LeadDetailModal {...props} changeCount={5} />)
    expect(await screen.findByText('Dilnoza: Hamkasb yozdi')).toBeTruthy()
    expect(screen.getByLabelText<HTMLInputElement>('Ism').value).toBe('Vali')

    fireEvent.click(screen.getByText('Saqlash'))
    await waitFor(() => expect(savedBody()).toEqual({ firstName: 'Vali', pipelineId: 'p-1' }))
  })

  it('shows its own message instead of the browser one when the network is down', async () => {
    answer('/api/leads/lead-1/notes', () => { throw new TypeError('Failed to fetch') })
    await reopen()
    fireEvent.change(screen.getByLabelText('Yangi eslatma'), { target: { value: 'Salom' } })
    fireEvent.click(screen.getByText('Eslatma yuborish'))
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith('Eslatma qoʻshishda xatolik'))
  })

  it('tells that the lead was not deleted when the window is closed during the countdown', async () => {
    const onClose = await reopen()
    fireEvent.click(await screen.findByText("Lidni o'chirish"))
    fireEvent.click(screen.getByLabelText('Yopish'))

    expect(onClose).toHaveBeenCalledTimes(1)
    expect(mocks.toast.info).toHaveBeenCalledTimes(1)
  })

  it('completes and reopens own or assigned tasks and creates a task with the chosen due date', async () => {
    const task = (id: string, extra: object) => ({ id, title: id, dueAt: '2027-01-15T10:00:00.000Z', isDone: false, ...extra })
    await reopen({
      '/api/me/permissions': { permissions: { ...adminPermissions, tasks: { create: true, edit: true } } },
      '/api/leads/lead-1': {
        ...lead,
        tasks: [
          task('meniki', { ownerId: 'u-1' }),
          task('ijrochiman', { ownerId: 'u-2', assignees: [{ id: 'u-1' }], isDone: true }),
          task('birovniki', { ownerId: 'u-2', assignees: [] }),
        ],
      },
    })
    const button = (name: string) => screen.getByText<HTMLButtonElement>(name)
    await waitFor(() => expect(button('meniki: ochiq').disabled).toBe(false))
    expect(button('birovniki: ochiq').disabled).toBe(true)

    fireEvent.click(button('meniki: ochiq'))
    expect(await screen.findByText('meniki: bajarilgan')).toBeTruthy()
    fireEvent.click(button('ijrochiman: bajarilgan'))
    expect(await screen.findByText('ijrochiman: ochiq')).toBeTruthy()

    answer('/api/tasks', () => ({ task: task('yangi', { ownerId: 'u-1' }) }))
    fireEvent.change(screen.getByLabelText('Yangi vazifa'), { target: { value: "Qo'ng'iroq" } })
    fireEvent.change(screen.getByLabelText('Vazifa muddati'), { target: { value: '2027-02-03T15:30' } })
    fireEvent.click(screen.getByText('Vazifa yuborish'))
    expect(await screen.findByText('yangi: ochiq')).toBeTruthy()
    const created = request.mock.calls.find(([url]) => url === '/api/tasks')
    expect(JSON.parse(String(created?.[1]?.body)).dueAt).toBe(new Date('2027-02-03T15:30').toISOString())
  })

  it('shows a mentioned employee by name and keeps the mention when the first save fails', async () => {
    let failing = true
    const send = vi.fn(() => {
      if (failing) throw new TypeError('Failed to fetch')
      return { note: { id: 'n-1', body: 'x', createdAt: '2026-05-01T10:00:00.000Z', author: { name: 'Men' } } }
    })
    answer('/api/leads/lead-1/notes', send)
    await reopen()

    fireEvent.click(await screen.findByText('Xodimni belgilash'))
    const input = screen.getByLabelText<HTMLInputElement>('Yangi eslatma')
    expect(input.value).toBe('@Vali Karimov ')
    fireEvent.click(screen.getByText('Eslatma yuborish'))
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(input.value).toBe('@Vali Karimov'))

    failing = false
    fireEvent.click(screen.getByText('Eslatma yuborish'))
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2))
    const bodies = request.mock.calls.filter(([url]) => url === '/api/leads/lead-1/notes').map(([, init]) => init?.body)
    expect(bodies).toEqual(Array(2).fill('{"body":"@[Vali Karimov](u-1)"}'))
  })

  it('drops the failed copy of a note once it is sent again', async () => {
    let fail = true
    answer('/api/leads/lead-1/notes', () => {
      if (fail) throw new Error('Tarmoq xatosi')
      return { note: { id: 'n-1', body: 'Salom', createdAt: '2026-05-01T10:00:00.000Z', author: { name: 'Men' } } }
    })
    await reopen()
    fireEvent.change(screen.getByLabelText('Yangi eslatma'), { target: { value: 'Salom' } })
    fireEvent.click(screen.getByText('Eslatma yuborish'))
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith('Tarmoq xatosi'))
    expect(screen.getAllByText(/Salom/)).toHaveLength(1)

    fail = false
    fireEvent.click(screen.getByText('Eslatma yuborish'))
    expect(await screen.findByText('Men: Salom')).toBeTruthy()
    expect(screen.getAllByText(/Salom/)).toHaveLength(1)
  })
})
