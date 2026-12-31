import type { ReactNode } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/client/api'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import { CreateLeadModal } from '../CreateLeadModal'

vi.mock('@/lib/client/fetch-with-csrf', () => ({ fetchWithCsrf: vi.fn(async () => Response.json({})) }))
vi.mock('@/lib/client/hooks/use-workspace-settings', () => ({
  useWorkspaceSettings: () => ({ isEnabled: () => true }),
}))
vi.mock('@/components/ui/confirm-dialog', () => ({ useConfirmDialog: () => ({ confirmAsync: vi.fn() }) }))
vi.mock('@/components/ui/MemberPicker', () => ({ MemberPicker: () => <div>Xodim tanlash</div> }))
vi.mock('@/components/ui/select', () => ({
  Select: ({ value, onValueChange, children }: { value?: string; onValueChange: (value: string) => void; children: ReactNode }) => (
    <select value={value ?? ''} onChange={(event) => onValueChange(event.target.value)}>
      <option value="">-</option>
      {children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: ReactNode }) => <>{children}</>,
  SelectItem: ({ value, children }: { value: string; children: ReactNode }) => <option value={value}>{children}</option>,
}))

const responses: Record<string, unknown> = {
  '/api/service-types': {
    serviceTypes: [
      { id: 'type-uni', key: 'university', name: "O'qish" },
      { id: 'type-visa', key: 'visa', name: 'Viza' },
    ],
  },
  '/api/custom-fields/definitions?entityType=lead&serviceTypeKey=visa': {
    definitions: [{ id: 'field-visa', key: 'visa', label: 'Viza turi', type: 'text', entityType: 'lead', required: false }],
  },
  '/api/leads/stages?pipelineId=p-1': {
    stages: [
      { id: 'UNASSIGNED', name: 'Saralanmaganlar', color: '#000' },
      { id: 'NEW', name: 'Yangi', color: '#000' },
    ],
  },
  '/api/universities': { universities: [{ id: 'uni-1', name: 'TDTU' }, { id: 'uni-2', name: 'SamDU' }] },
  '/api/universities/uni-1?preferenceMode=true': {
    university: {
      id: 'uni-1',
      name: 'TDTU',
      faculties: [{ id: 'f-1', name: 'Mexanika' }, { id: 'f-2', name: 'Energetika' }],
      programs: [
        { id: 'pr-1', name: 'Avtomobil', facultyId: 'f-1', degree: 'bachelor' },
        { id: 'pr-2', name: 'Elektr', facultyId: 'f-2', degree: 'bachelor' },
      ],
    },
  },
}

function select(optionName: string, value: string) {
  fireEvent.change(screen.getByRole('option', { name: optionName }).closest('select')!, { target: { value } })
}

async function savedLead() {
  fireEvent.change(screen.getByPlaceholderText("Masalan: Yangi mijoz so'rovi"), { target: { value: 'Olim' } })
  fireEvent.submit(document.querySelector('form')!)
  await waitFor(() => expect(fetchWithCsrf).toHaveBeenCalled())
  return JSON.parse(String(vi.mocked(fetchWithCsrf).mock.calls[0][1]?.body))
}

describe('CreateLeadModal', () => {
  beforeEach(() => {
    vi.mocked(fetchWithCsrf).mockClear()
    vi.spyOn(api, 'request').mockImplementation((async (url: string) => responses[url] ?? {}) as never)
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ sources: [] })))
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('puts a new lead into the first working stage and offers only what the role may do', async () => {
    render(<CreateLeadModal onClose={vi.fn()} onCreated={vi.fn()} pipelineId="p-1" canAssignOwner={false} canCreateStage={false} />)
    await screen.findByRole('option', { name: 'Yangi' })

    expect(screen.queryByText('Xodim tanlash')).toBeNull()
    expect(screen.queryByText("Yangi bosqich qo'shish")).toBeNull()
    expect((await savedLead()).status).toBe('NEW')
    // Sozlamalarda o'chirilgan manbalar taklif qilinmaydi
    expect(fetch).toHaveBeenCalledWith('/api/lead-sources?active=true', expect.anything())
  })

  it('names the window, its close button and every field', async () => {
    render(<CreateLeadModal onClose={vi.fn()} onCreated={vi.fn()} pipelineId="p-1" canAssignOwner canCreateStage />)
    await screen.findByRole('option', { name: 'Viza' })
    select('Viza', 'type-visa')
    await screen.findByLabelText('Viza turi')

    expect(screen.getByRole('dialog', { name: "Yangi lid qo'shish" })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Yopish' })).toBeTruthy()
    for (const name of ['Ism', 'Familiya', 'Telefon', 'Email', "Yangi bosqich qo'shish"]) {
      expect(screen.getByLabelText(name).tagName).toBe('INPUT')
    }
    expect([...document.querySelectorAll('label')].filter((label) => !label.htmlFor)).toEqual([])
  })

  it('does not send a field of a service type that is no longer chosen', async () => {
    render(<CreateLeadModal onClose={vi.fn()} onCreated={vi.fn()} pipelineId="p-1" canAssignOwner canCreateStage />)
    await screen.findByRole('option', { name: 'Viza' })
    select('Viza', 'type-visa')
    const label = await screen.findByText('Viza turi')
    fireEvent.change(label.parentElement!.querySelector('input')!, { target: { value: 'Turizm' } })
    select('Viza', 'type-uni')
    await waitFor(() => expect(screen.queryByText('Viza turi')).toBeNull())

    expect(await savedLead()).toMatchObject({ serviceTypeId: 'type-uni', customFields: [] })
  })

  it('clears the program when the faculty changes', async () => {
    render(<CreateLeadModal onClose={vi.fn()} onCreated={vi.fn()} pipelineId="p-1" canAssignOwner canCreateStage />)
    await screen.findByRole('option', { name: 'TDTU' })
    select('TDTU', 'uni-1')
    await screen.findByRole('option', { name: 'Avtomobil' })
    select('Avtomobil', 'pr-1')
    select('Energetika', 'f-2')

    expect(await savedLead()).toMatchObject({ universityId: 'uni-1', facultyId: 'f-2', programId: null })
  })

  it('clears the choices that depend on the degree and on the university', async () => {
    render(<CreateLeadModal onClose={vi.fn()} onCreated={vi.fn()} pipelineId="p-1" canAssignOwner canCreateStage />)
    await screen.findByRole('option', { name: 'TDTU' })
    select('TDTU', 'uni-1')
    await screen.findByRole('option', { name: 'Avtomobil' })
    select('Mexanika', 'f-1')
    select('Avtomobil', 'pr-1')
    fireEvent.change(document.querySelector('option[value="bachelor"]')!.closest('select')!, { target: { value: 'bachelor' } })
    expect(await savedLead()).toMatchObject({ facultyId: 'f-1', programId: null })

    vi.mocked(fetchWithCsrf).mockClear()
    select('Avtomobil', 'pr-1')
    select('TDTU', 'uni-2')
    expect(await savedLead()).toMatchObject({ universityId: 'uni-2', facultyId: null, programId: null })
  })

  it('names the wrong field the way the form does', async () => {
    const toastError = vi.spyOn(toast, 'error')
    vi.mocked(fetchWithCsrf).mockResolvedValueOnce(
      Response.json(
        { error: 'Invalid body', issues: { formErrors: [], fieldErrors: { email: ["Noto'g'ri email"], name: ['Juda uzun'] } } },
        { status: 400 }
      )
    )
    render(<CreateLeadModal onClose={vi.fn()} onCreated={vi.fn()} pipelineId="p-1" canAssignOwner canCreateStage />)
    await savedLead()

    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Email: Noto'g'ri email; Juda uzun"))
  })
})
