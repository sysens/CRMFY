import type { ReactNode } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import {
  PointerSensor,
  TouchSensor,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type SensorDescriptor,
  type SensorOptions,
} from '@dnd-kit/core'
import { SWRConfig } from 'swr'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

interface DndHandlers {
  sensors: SensorDescriptor<SensorOptions>[]
  onDragStart: (event: DragStartEvent) => void
  onDragOver: (event: DragOverEvent) => void
  onDragEnd: (event: DragEndEvent) => Promise<void>
}

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  toast: { error: vi.fn(), info: vi.fn(), success: vi.fn(), loading: vi.fn(() => 'toast-1') },
  dnd: { current: null as DndHandlers | null },
  search: { params: new URLSearchParams() },
}))

vi.mock('@dnd-kit/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@dnd-kit/core')>()),
  DndContext: ({ children, ...handlers }: DndHandlers & { children: ReactNode }) => {
    mocks.dnd.current = handlers
    return <>{children}</>
  },
  DragOverlay: () => null,
}))
vi.mock('next/navigation', () => {
  const router = { replace: vi.fn() }
  return { useRouter: () => router, useSearchParams: () => mocks.search.params }
})
vi.mock('sonner', () => ({ toast: mocks.toast }))
vi.mock('@/lib/client/api', () => ({ api: { request: mocks.request }, ApiError: class extends Error {} }))
vi.mock('@/lib/client/use-pusher', () => ({ usePusher: vi.fn() }))
vi.mock('@/lib/client/hooks/use-workspace-settings', () => ({
  useWorkspaceSettings: () => ({ isEnabled: () => false }),
}))
vi.mock('@/components/ui/confirm-dialog', () => ({ useConfirmDialog: () => ({ confirmAsync: vi.fn() }) }))
vi.mock('@/components/ui/select', () => ({
  Select: ({ value, onValueChange, children }: { value: string; onValueChange: (value: string) => void; children: ReactNode }) => (
    <select value={value} onChange={(event) => onValueChange(event.target.value)}>{children}</select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: ReactNode }) => <>{children}</>,
  SelectItem: ({ value, children }: { value: string; children: ReactNode }) => <option value={value}>{children}</option>,
}))
vi.mock('@/components/ui/split-action-button', () => ({
  SplitActionButton: ({ items }: { items: { label: string; onClick: () => void }[] }) => (
    <>{items.map((item) => <button key={item.label} onClick={item.onClick}>{item.label}</button>)}</>
  ),
}))
vi.mock('../LeadDetailModal', async () => {
  const { useState } = await import('react')
  return {
    LeadDetailModal: ({ leadId, onClose, changeCount }: { leadId: string; onClose: () => void; changeCount: number }) => {
      const [mountedFor] = useState(leadId)
      return <p onClick={onClose} data-changes={changeCount}>Ochiq lid: {mountedFor}</p>
    },
  }
})
vi.mock('../CreateLeadModal', () => ({ CreateLeadModal: () => null }))
vi.mock('@/components/deals/StageAutomationModal', () => ({ StageAutomationModal: () => null }))
vi.mock('@/components/kanban/WorkflowBoardEditDialog', () => ({ WorkflowBoardEditDialog: () => null }))

import { workflowColumnSortableId } from '@/components/kanban/SortableWorkflowKanbanColumn'
import { usePusher } from '@/lib/client/use-pusher'
import { LeadsBoard } from '../LeadsBoard'

const lead = (id: string, title: string) => ({
  id,
  title,
  status: 'NEW',
  createdAt: '2026-01-01T00:00:00.000Z',
  overdueTaskCount: 0,
})

const allPermissions = {
  leads: { view: true, create: true, edit: true, export: true, edit_all: true },
  lead_stages: { view: true, create: true, edit: true, delete: true },
  pipelines: { view: true, create: true },
}
const leadPipeline = { id: 'p1', name: 'Sotuv' }

let kanbanRequests: URLSearchParams[]
let permissions: Record<string, Record<string, boolean>>
let pipelines: { id: string; name: string }[]
let contactedLeads: ReturnType<typeof lead>[]

async function renderBoard() {
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <LeadsBoard />
    </SWRConfig>
  )
  await screen.findByText('Ikkinchi')
}

/** NEW ustunida 3 ta lid bor, uchinchisi faqat ikkinchi sahifada keladi */
function kanbanResponse(params: URLSearchParams) {
  const page = (hasMore: boolean) => ({
    id: 'NEW', name: 'Yangi', color: '#3b82f6', total: 3, hasMore, nextCursor: hasMore ? 'l2' : null,
  })
  if (params.get('cursor')) {
    const contact = { id: 'c3', name: 'Vali Aliyev', email: null, phone: '998901112233' }
    return { statuses: [page(false)], leads: [{ ...lead('l3', 'Олим Каримов'), contact }] }
  }
  if (params.get('q')) {
    return { statuses: [{ ...page(false), total: 2 }], leads: [lead('l1', 'Birinchi'), lead('l3', 'Олим Каримов')] }
  }
  return {
    statuses: [page(true), { id: 'CONTACTED', name: 'Aloqa', color: '#f59e0b', total: contactedLeads.length }],
    leads: [lead('l1', 'Birinchi'), lead('l2', 'Ikkinchi'), ...contactedLeads],
  }
}

async function dragTo(activeId: string, overId: string, onTheWay?: () => void) {
  const active = { id: activeId, data: { current: { type: 'Lead' } } }
  act(() => mocks.dnd.current?.onDragStart({ active } as unknown as DragStartEvent))
  onTheWay?.()
  await act(async () => {
    await mocks.dnd.current?.onDragEnd({ active, over: { id: overId } } as unknown as DragEndEvent)
  })
}

async function search(value: string) {
  fireEvent.change(screen.getByPlaceholderText('Lidlar bo‘yicha qidiruv'), { target: { value } })
  await screen.findByText('Олим Каримов')
}

describe('LeadsBoard', () => {
  beforeEach(async () => {
    kanbanRequests = []
    permissions = allPermissions
    pipelines = [leadPipeline]
    contactedLeads = []
    mocks.search.params = new URLSearchParams()
    mocks.request.mockReset().mockResolvedValue({})
    Object.values(mocks.toast).forEach((fn) => fn.mockClear())
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const url = new URL(input, 'http://localhost')
      if (url.pathname === '/api/pipelines') return Response.json({ pipelines })
      if (url.pathname === '/api/me/permissions') return Response.json({ permissions })
      if (url.pathname === '/api/lead-sources') return Response.json({ sources: [{ id: 's9', name: 'Sayt' }] })
      if (url.pathname !== '/api/leads/kanban') return Response.json({})
      kanbanRequests.push(url.searchParams)
      return Response.json(kanbanResponse(url.searchParams))
    }))
    await renderBoard()
    await screen.findByText('Eksport qilish')
    await waitFor(() => expect(kanbanRequests.some((params) => params.get('pipelineId') === 'p1')).toBe(true))
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('moves a lead dropped on the empty space of another column', async () => {
    await dragTo('l1', workflowColumnSortableId('CONTACTED'))

    expect(mocks.request).toHaveBeenCalledWith('/api/leads/l1', {
      method: 'PATCH',
      body: JSON.stringify({ status: 'CONTACTED', pipelineId: 'p1' }),
    })
  })

  it('moves a lead to the end when it is dropped below the cards of its own column', async () => {
    await dragTo('l1', workflowColumnSortableId('NEW'))

    const [url, init] = mocks.request.mock.calls[0]
    expect(url).toBe('/api/leads/reorder')
    expect(JSON.parse(init.body)).toEqual({ leadId: 'l1', afterLeadId: 'l2', pipelineId: 'p1' })
  })

  it('saves the place a card is dropped at in another column', async () => {
    cleanup()
    contactedLeads = ['c1', 'c2'].map((id) => ({ ...lead(id, id), status: 'CONTACTED' }))
    await renderBoard()

    const dragOver = (overId: string) =>
      act(() => mocks.dnd.current?.onDragOver({
        active: { id: 'l1', data: { current: { type: 'Lead' } } },
        over: { id: overId },
      } as unknown as DragOverEvent))
    await dragTo('l1', 'c2', () => dragOver('c1'))

    expect(JSON.parse(mocks.request.mock.calls[0][1].body)).toEqual({
      status: 'CONTACTED',
      pipelineId: 'p1',
      afterLeadId: 'c2',
    })
  })

  it('loads the next page after the card that is now the last one', async () => {
    await dragTo('l2', 'l1')
    fireEvent.click(screen.getByText('Yana yuklash'))

    await screen.findByText('Олим Каримов')
    expect(kanbanRequests.at(-1)?.get('cursor')).toBe('l1')
  })

  it('saves the order of columns with one request, also when dropped on a card', async () => {
    await dragTo(workflowColumnSortableId('CONTACTED'), 'l1')

    expect(mocks.request.mock.calls).toEqual([
      ['/api/leads/stages/reorder', {
        method: 'POST',
        body: JSON.stringify({ pipelineId: 'p1', orderedIds: ['CONTACTED', 'NEW'] }),
      }],
    ])
  })

  it('does not interrupt the next drag when the previous move fails', async () => {
    let failFirstMove = (_error: Error) => {}
    mocks.request.mockImplementationOnce(() => new Promise((_resolve, reject) => { failFirstMove = reject }))
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const start = (id: string) =>
      act(() => mocks.dnd.current?.onDragStart({ active: { id, data: { current: { type: 'Lead' } } } } as unknown as DragStartEvent))
    const drop = (id: string) =>
      mocks.dnd.current?.onDragEnd({ active: { id }, over: { id: workflowColumnSortableId('CONTACTED') } } as unknown as DragEndEvent)

    start('l1')
    let firstMove: Promise<void> | undefined
    act(() => { firstMove = drop('l1') })
    start('l2')
    await act(async () => {
      failFirstMove(new Error('Tarmoq xatosi'))
      await firstMove
    })
    await act(async () => { await drop('l2') })

    expect(mocks.toast.error).toHaveBeenCalledWith('Tarmoq xatosi')
    expect(mocks.request.mock.calls.map(([url]) => url)).toEqual(['/api/leads/l1', '/api/leads/l2'])
    expect(mocks.toast.success).toHaveBeenCalledWith('Lid holati yangilandi')
  })

  it('reads column totals from the server when the updated lead is not loaded', async () => {
    const onLeadUpdate = vi.mocked(usePusher).mock.lastCall?.[0].onLeadUpdate
    const before = kanbanRequests.length
    act(() => onLeadUpdate?.({ leadId: 'l3', previousStatus: 'CONTACTED' } as never))

    await waitFor(() => expect(kanbanRequests.length).toBe(before + 2))
    expect(kanbanRequests.slice(before).map((params) => [params.get('leadId'), params.get('limit')])).toEqual([
      ['l3', '50'],
      [null, '1'],
    ])
  })

  it('scrolls when a finger swipes over a card and lifts the card only after a hold', () => {
    const sensors = mocks.dnd.current?.sensors ?? []
    // PointerSensor barmoqni ham kuzatadi: u qolsa, surish yana kartani ko'taradi
    expect(sensors.some(({ sensor }) => sensor === PointerSensor)).toBe(false)
    expect(sensors.find(({ sensor }) => sensor === TouchSensor)?.options).toEqual({
      activationConstraint: { delay: 250, tolerance: 8 },
    })
    const card = screen.getByText('Birinchi').closest<HTMLElement>('[aria-roledescription="sortable"]')
    expect(card?.style.touchAction).toBe('manipulation')
  })

  it('tells the open lead window only about changes of that lead', () => {
    fireEvent.click(screen.getByText('Birinchi'))
    const change = (leadId: string) => {
      const onLeadUpdate = vi.mocked(usePusher).mock.lastCall?.[0].onLeadUpdate
      act(() => onLeadUpdate?.({ leadId }))
      return screen.getByText('Ochiq lid: l1').dataset.changes
    }
    expect([change('l2'), change('l1')]).toEqual(['0', '1'])
  })

  it('offers to retry when the board cannot be loaded, and loads it on request', async () => {
    cleanup()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const board = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation(async () => new Response(null, { status: 500 }))
    render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <LeadsBoard />
      </SWRConfig>
    )
    const retry = await screen.findByText('Qayta urinish')

    vi.mocked(fetch).mockImplementation(board)
    fireEvent.click(retry)
    expect(await screen.findByText('Ikkinchi')).toBeTruthy()
    expect(screen.queryByText('Qayta urinish')).toBeNull()
  })

  it('opens a lead with Enter and starts a new dialog for another lead', () => {
    const open = (title: string) =>
      fireEvent.keyDown(screen.getByText(title).closest<HTMLElement>('[aria-roledescription="sortable"]')!, { key: 'Enter', code: 'Enter' })
    open('Birinchi')
    expect(screen.getByText('Ochiq lid: l1')).toBeTruthy()

    // Eski oyna qolsa, birinchi lidning kechikkan javobi ikkinchisining ustiga saqlanishi mumkin
    open('Ikkinchi')
    expect(screen.getByText('Ochiq lid: l2')).toBeTruthy()
  })

  it('opens the lead of a link once: closing it holds while the address still has the id', async () => {
    cleanup()
    mocks.search.params = new URLSearchParams('id=l2')
    await renderBoard()

    fireEvent.click(await screen.findByText('Ochiq lid: l2'))
    expect(screen.queryByText('Ochiq lid: l2')).toBeNull()
  })

  it('hides the actions the role may not do', async () => {
    cleanup()
    permissions = { leads: { view: true, create: true }, lead_stages: { view: true } }
    await renderBoard()

    await screen.findByText('Yangi lid')
    expect(screen.queryByText('Eksport qilish')).toBeNull()
    expect(screen.queryByText("Bosqich qo'shish")).toBeNull()
  })

  it('offers to create the missing lead pipeline', async () => {
    cleanup()
    pipelines = []
    await renderBoard()
    mocks.request.mockImplementation(async () => {
      pipelines = [leadPipeline]
      return {}
    })
    fireEvent.click(await screen.findByText('Lid voronkasini yaratish'))

    await waitFor(() => expect(screen.queryByText('Lid voronkasini yaratish')).toBeNull())
    expect(mocks.request).toHaveBeenCalledWith('/api/pipelines', {
      method: 'POST',
      body: JSON.stringify({ name: 'Lidlar', entityType: 'leads' }),
    })
  })

  it('searches on the server with a trimmed query and does not save the order of a filtered list', async () => {
    await search(' Олим ')
    expect(kanbanRequests.at(-1)?.get('q')).toBe('Олим')
    expect(screen.queryByText('Ikkinchi')).toBeNull()

    await dragTo('l1', 'l3')
    expect(mocks.request).not.toHaveBeenCalled()
    expect(mocks.toast.info).toHaveBeenCalledTimes(1)
  })

  it('filters by a source that no loaded card has', async () => {
    await screen.findByText('Sayt')
    fireEvent.change(screen.getByDisplayValue('Barcha manbalar'), { target: { value: 's9' } })

    await waitFor(() => expect(kanbanRequests.at(-1)?.get('leadSourceId')).toBe('s9'))
  })

  describe('export', () => {
    const createObjectURL = vi.fn()

    beforeEach(() => {
      createObjectURL.mockReset().mockReturnValue('blob:csv')
      URL.createObjectURL = createObjectURL
      URL.revokeObjectURL = vi.fn()
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    })

    it('writes leads that are not loaded on the board, starting with a UTF-8 BOM', async () => {
      fireEvent.click(screen.getByText('Eksport qilish'))
      await waitFor(() => expect(createObjectURL).toHaveBeenCalled())

      const bytes = await new Promise<Uint8Array>((resolve) => {
        const reader = new FileReader()
        reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer))
        reader.readAsArrayBuffer(createObjectURL.mock.calls[0][0] as Blob)
      })
      expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
      const csv = new TextDecoder().decode(bytes)
      for (const title of ['Birinchi', 'Ikkinchi', 'Олим Каримов']) expect(csv).toContain(title)
      // Lidning o'zida ism va telefon bo'lmasa, mijozniki yoziladi
      for (const value of ['Vali Aliyev', '998901112233']) expect(csv).toContain(value)
      expect(csv).toMatch(/"2026-01-01 \d\d:00"|"2025-12-31 \d\d:00"/)
    })

    it('writes no file when a page cannot be loaded', async () => {
      const board = vi.mocked(fetch).getMockImplementation()
      vi.mocked(fetch).mockImplementation(async (input, init) =>
        String(input).includes('cursor=') ? new Response(null, { status: 429 }) : board!(input, init)
      )
      vi.spyOn(console, 'error').mockImplementation(() => undefined)
      fireEvent.click(screen.getByText('Eksport qilish'))

      await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith('Eksportda xatolik', { id: 'toast-1' }))
      expect(createObjectURL).not.toHaveBeenCalled()
    })
  })
})
