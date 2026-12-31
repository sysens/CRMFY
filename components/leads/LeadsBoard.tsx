'use client'

import React, { useEffect, useMemo, useState, useCallback, Suspense, useRef } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import useSWR from 'swr'
import { format } from 'date-fns'
import { Bot, Download, Loader2, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragStartEvent,
  type DragOverEvent,
  type DragEndEvent,
  useDroppable,
  defaultDropAnimationSideEffects,
  type DragCancelEvent,
} from '@dnd-kit/core'
import {
  arrayMove,
  SortableContext,
  horizontalListSortingStrategy,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'

import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { SplitActionButton } from '@/components/ui/split-action-button'
import { useConfirmDialog } from '@/components/ui/confirm-dialog'
import { toast } from 'sonner'
import { LeadCard } from './LeadCard'
import { LeadDetailModal } from './LeadDetailModal'
import { CreateLeadModal } from './CreateLeadModal'
import {
  appendLeadColumnPage,
  applyLeadCardUpdate,
  applyLeadColumnTotals,
  buildLeadBoardColumns,
  commitLeadColumnMove,
  loadAllLeadBoardColumns,
  returnLeadToColumn,
  type LeadBoardColumn,
  type LeadBoardStatusMeta,
  type LeadDragOrigin,
} from './lead-board-state'
import { api } from '@/lib/client/api'
import { resolveErrorToastMessage } from '@/lib/client/error-handling'
import { useDebounce } from '@/lib/client/hooks'
import { useWorkspaceSettings } from '@/lib/client/hooks/use-workspace-settings'
import { cn } from '@/lib/utils'
import { resolveKanbanTone, WorkflowKanbanColumnShell } from '@/components/kanban/WorkflowKanbanColumnShell'
import { WorkflowBoardEditDialog, type WorkflowBoardEditValue } from '@/components/kanban/WorkflowBoardEditDialog'
import { WorkflowDragOverlay } from '@/components/kanban/WorkflowDragOverlay'
import { StageAutomationModal } from '@/components/deals/StageAutomationModal'
import {
  getWorkflowColumnId,
  SortableWorkflowKanbanColumn,
  workflowAutoScroll,
  workflowCardCollisionDetection,
  workflowColumnSortableId,
} from '@/components/kanban/SortableWorkflowKanbanColumn'
import { buildDragAccessibility } from '@/components/kanban/workflow-drag-accessibility'
import { BoardLoadingSkeleton } from '@/components/deals/components/BoardLoadingSkeleton'
import { escapeCsvCell } from '@/lib/shared/csv'
import { usePusher } from '@/lib/client/use-pusher'
import type { LeadUpdatedEvent } from '@/lib/types/pusher'

interface Lead {
  id: string
  title: string
  name?: string
  phone?: string
  email?: string
  status: string
  createdAt: string
  statusChangedAt?: string | null
  overdueTaskCount: number
  completedTaskCount?: number
  totalTaskCount?: number
  crmDocumentsCount?: number
  mentionCount?: number
  owner?: {
    id: string
    name: string | null
    email: string | null
    avatarUrl?: string | null
    roleLabel?: string | null
  } | null
  contact?: {
    id: string
    name: string | null
    email: string | null
    phone: string | null
    avatarUrl?: string | null
  } | null
  leadSource?: {
    id: string
    name: string
    slug?: string | null
  } | null
  serviceType?: { id: string; key: string; name: string } | null
  university?: { id: string; name: string } | null
  faculty?: { id: string; name: string } | null
  program?: { id: string; name: string; degree?: string | null } | null
}

type LeadStatus = LeadBoardStatusMeta

interface Pipeline {
  id: string
  name: string
  stages?: Array<{ id: string; name: string }>
}

interface KanbanResponse {
  statuses: LeadStatus[]
  leads: Lead[]
}

type LeadColumn = LeadBoardColumn<Lead>

interface LeadSourceFilterOption {
  id: string
  name: string
}

/** Har bir ustun uchun bir sahifada yuklanadigan lidlar soni */
const LEAD_KANBAN_PAGE_SIZE = 50
/** Server ruxsat beradigan eng katta sahifa */
const LEAD_KANBAN_MAX_PAGE_SIZE = 100
const REALTIME_REFRESH_DEBOUNCE_MS = 250
/** Bir vaqtda kutilayotgan karta yangilanishlari shundan oshsa, bitta to'liq yangilash qilinadi */
const MAX_PENDING_LEAD_CARD_REFRESHES = 20
const CONVERSION_DROP_HINT = "Lidni bitimga o'tkazish uchun kartadagi \"Bitimga o'tkazish\" amalidan foydalaning"
const REORDER_WHILE_FILTERED_HINT = "Qidiruv yoki filtr paytida kartalar tartibini o'zgartirib bo'lmaydi"

function buildLeadKanbanUrl(pipelineId: string | null | undefined, extraParams: Record<string, string> = {}): string {
  const params = new URLSearchParams()
  if (pipelineId) params.set('pipelineId', pipelineId)
  params.set('limit', String(LEAD_KANBAN_PAGE_SIZE))
  for (const [key, value] of Object.entries(extraParams)) {
    params.set(key, value)
  }
  return `/api/leads/kanban?${params.toString()}`
}

async function readKanbanResponse(res: Response): Promise<KanbanResponse> {
  const data = (await res.json()) as Partial<KanbanResponse> | null
  const statuses = data?.statuses
  const leads = data?.leads
  return {
    statuses: Array.isArray(statuses) ? statuses : [],
    leads: Array.isArray(leads) ? leads : [],
  }
}

const permissionsFetcher = (url: string) =>
  fetch(url, { credentials: 'include' }).then((res) => (res.ok ? res.json() : Promise.reject(new Error('Not ok'))))

const DroppableColumnBody = ({ column, children }: { column: LeadColumn; children: React.ReactNode }) => {
  const { setNodeRef } = useDroppable({ id: column.id })
  return (
    <div
      ref={setNodeRef}
      className=""
    >
      {children}
    </div>
  )
}

const SortableLeadItem = ({
  lead,
  showEducationDetails,
  disabled,
}: {
  lead: Lead
  showEducationDetails: boolean
  disabled: boolean
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: lead.id,
    data: { type: 'Lead', lead },
    disabled,
  })

  const style: React.CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
    opacity: isDragging ? 0.3 : 1,
    touchAction: 'manipulation',
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      // Surib bo'lmaydigan karta ham bosilganda ochiladi
      aria-disabled={undefined}
      onKeyDown={(event) => {
        // Karta ichidagi havola o'z klavishlarini o'zi boshqaradi
        if (event.target !== event.currentTarget) return
        if (event.key === 'Enter' && !isDragging) event.currentTarget.click()
        else listeners?.onKeyDown?.(event)
      }}
    >
      <LeadCard lead={lead} showEducationDetails={showEducationDetails} />
    </div>
  )
}

const LEADS_PIPELINE_STORAGE_KEY = 'leads_active_pipeline_id'

const LeadsBoardInner = () => {
  const { confirmAsync } = useConfirmDialog()
  const [columns, setColumns] = useState<LeadColumn[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [boardFailed, setBoardFailed] = useState(false)
  const [activeLead, setActiveLead] = useState<Lead | null>(null)
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null)
  const [openLeadChangeCount, setOpenLeadChangeCount] = useState(0)
  const [searchQuery, setSearchQuery] = useState('')
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false)
  const [createInitialStageId, setCreateInitialStageId] = useState<string | null>(null)
  const [isAutomationOpen, setIsAutomationOpen] = useState(false)
  const [automationStageId, setAutomationStageId] = useState<string | null>(null)
  const [isStageDialogOpen, setIsStageDialogOpen] = useState(false)
  const [editingStage, setEditingStage] = useState<LeadStatus | null>(null)
  const [editingStageName, setEditingStageName] = useState('')
  const [editingStageColor, setEditingStageColor] = useState('#FF7A3F')
  const [savingStageId, setSavingStageId] = useState<string | null>(null)
  const [deletingStageId, setDeletingStageId] = useState<string | null>(null)
  const [dndKey, setDndKey] = useState(0)
  const [collapsedStageIds, setCollapsedStageIds] = useState<Set<string>>(new Set())
  const dragOriginRef = useRef<LeadDragOrigin | null>(null)
  const columnsRef = useRef<LeadColumn[]>([])
  const realtimeRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const leadRefreshTimersRef = useRef<
    Map<string, { timer: ReturnType<typeof setTimeout>; previousStatus: string | null | undefined }>
  >(new Map())
  const boardRequestIdRef = useRef(0)
  const isExportingRef = useRef(false)
  const loadingMoreColumnIdsRef = useRef<Set<string>>(new Set())
  const [loadingMoreColumnIds, setLoadingMoreColumnIds] = useState<Set<string>>(() => new Set())
  const [workspaceId, setWorkspaceId] = useState<string | null>(null)
  const { isEnabled } = useWorkspaceSettings()
  const isEducationEnabled = isEnabled('education')

  // Pipeline selector state
  const [pipelines, setPipelines] = useState<Pipeline[]>([])
  const [hasNoPipeline, setHasNoPipeline] = useState(false)
  const [isCreatingPipeline, setIsCreatingPipeline] = useState(false)
  const [activePipelineId, setActivePipelineIdState] = useState<string | null>(null)

  const { data: permissionData } = useSWR<{ permissions?: Record<string, Record<string, boolean>> }>(
    '/api/me/permissions',
    permissionsFetcher,
    { revalidateOnFocus: false }
  )
  const permissions = permissionData?.permissions
  const canCreateLead = !!permissions?.leads?.create
  const canEditLead = !!permissions?.leads?.edit
  const canExportLeads = !!permissions?.leads?.export
  // Bosqich va robotlar voronkaga bog'liq: voronkasiz server ularni saqlamaydi
  const canCreateStage = !!activePipelineId && !!permissions?.lead_stages?.create
  const canEditStage = !!activePipelineId && !!permissions?.lead_stages?.edit
  const canDeleteStage = !!activePipelineId && !!permissions?.lead_stages?.delete
  const canViewAutomations = !!activePipelineId && !!permissions?.automations?.view
  const [leadSourceFilter, setLeadSourceFilter] = useState('all')
  const [leadSourceOptions, setLeadSourceOptions] = useState<LeadSourceFilterOption[]>([])
  const debouncedSearch = useDebounce(searchQuery.trim(), 400)
  const isFiltered = debouncedSearch !== '' || leadSourceFilter !== 'all'
  // Ref: fetchBoard barqaror qoladi (aks holda har qidiruvda voronkalar ham qayta yuklanardi)
  const boardFiltersRef = useRef<Record<string, string>>({})

  const searchParams = useSearchParams()
  const router = useRouter()
  const urlLeadId = searchParams?.get('id') ?? null

  // Havoladagi lid bir marta ochiladi: yopilganda manzil hali yangilanmagan bo'lsa ham qayta ochilmaydi
  const [openedUrlLeadId, setOpenedUrlLeadId] = useState<string | null>(null)
  if (urlLeadId !== openedUrlLeadId) {
    setOpenedUrlLeadId(urlLeadId)
    if (urlLeadId) setSelectedLeadId(urlLeadId)
  }

  // Barqaror referens: LeadDetailModal fetchLead'i onClose'ga bog'liq — har renderda yangi
  // funksiya bo'lsa, doskadagi har bir yangilanish ochiq lidni qayta yuklab, tahrirlarni o'chirardi.
  const handleCloseDetail = useCallback(() => {
    setSelectedLeadId(null)
    if (urlLeadId) {
      const params = new URLSearchParams(searchParams?.toString() ?? '')
      params.delete('id')
      router.replace(`/leads${params.toString() ? `?${params.toString()}` : ''}`)
    }
  }, [router, searchParams, urlLeadId])

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    // Telefonda barmoq surilsa taxta aylanadi, karta bosib turilgandan keyingina ko'tariladi
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const dragAccessibility = useMemo(
    () =>
      buildDragAccessibility(
        columns.map((column) => ({
          id: column.id,
          title: column.title,
          cards: column.leads.map((lead) => ({ id: lead.id, title: lead.title || lead.name || 'Nomsiz lid' })),
        }))
      ),
    [columns]
  )

  const setActivePipelineId = useCallback((id: string) => {
    boardRequestIdRef.current += 1
    setColumns([])
    setCollapsedStageIds(new Set())
    setDndKey((key) => key + 1)
    setActivePipelineIdState(id)
    try { localStorage.setItem(LEADS_PIPELINE_STORAGE_KEY, id) } catch { /* ignore */ }
  }, [])

  const fetchPipelines = useCallback(async () => {
    try {
      const res = await fetch('/api/pipelines?purpose=leads')
      if (!res.ok) {
        toast.error("Voronkalarni yuklab bo'lmadi")
        return null
      }
      const body = await res.json().catch(() => ({}))
      const list: Pipeline[] = body.pipelines || []
      setPipelines(list)
      setHasNoPipeline(list.length === 0)
      // Restore saved pipeline or pick first
      const saved = (() => { try { return localStorage.getItem(LEADS_PIPELINE_STORAGE_KEY) } catch { return null } })()
      const validSaved = saved && list.some((p) => p.id === saved) ? saved : null
      const initial = validSaved ?? list[0]?.id ?? null
      setActivePipelineIdState(initial)
      return initial
    } catch {
      toast.error("Voronkalarni yuklab bo'lmadi")
      return null
    }
  }, [])

  const handleCreatePipeline = useCallback(async () => {
    setIsCreatingPipeline(true)
    try {
      await api.request('/api/pipelines', {
        method: 'POST',
        body: JSON.stringify({ name: 'Lidlar', entityType: 'leads' }),
      })
      toast.success('Lid voronkasi yaratildi')
      await fetchPipelines()
    } catch (err) {
      const message = resolveErrorToastMessage(err, "Lid voronkasini yaratib bo'lmadi")
      if (message) toast.error(message)
    } finally {
      setIsCreatingPipeline(false)
    }
  }, [fetchPipelines])

  const fetchBoard = useCallback(async (pipelineId?: string | null) => {
    const requestId = boardRequestIdRef.current + 1
    boardRequestIdRef.current = requestId
    setIsLoading(true)
    setBoardFailed(false)
    try {
      const res = await fetch(buildLeadKanbanUrl(pipelineId, boardFiltersRef.current))
      if (!res.ok) throw new Error('Failed to fetch leads')
      const data = await readKanbanResponse(res)

      if (requestId !== boardRequestIdRef.current) return
      // To'liq yangilash qo'shimcha yuklangan sahifalarni ham qayta tiklaydi (birinchi sahifaga qaytadi).
      setColumns(buildLeadBoardColumns(data.statuses, data.leads))
    } catch (err) {
      if (requestId !== boardRequestIdRef.current) return
      console.error('Failed to fetch leads:', err)
      setBoardFailed(true)
      toast.error('Lidlarni yuklashda xatolik yuz berdi')
    } finally {
      if (requestId === boardRequestIdRef.current) {
        setIsLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const res = await fetch('/api/me')
        if (!res.ok) return
        const data = await res.json().catch(() => ({}))
        const nextWorkspaceId =
          typeof data?.workspace?.id === 'string' ? data.workspace.id : null
        if (!cancelled) {
          setWorkspaceId(nextWorkspaceId)
        }
      } catch {
        if (!cancelled) {
          setWorkspaceId(null)
        }
      }
    })()

    return () => {
      cancelled = true
    }
  }, [])

  const clearPendingLeadRefreshes = useCallback(() => {
    for (const pending of leadRefreshTimersRef.current.values()) {
      clearTimeout(pending.timer)
    }
    leadRefreshTimersRef.current.clear()
  }, [])

  const scheduleFullRefresh = useCallback(() => {
    // To'liq yangilash kutilayotgan barcha karta yangilanishlarini qamrab oladi.
    clearPendingLeadRefreshes()
    if (realtimeRefreshTimerRef.current) {
      clearTimeout(realtimeRefreshTimerRef.current)
    }
    realtimeRefreshTimerRef.current = setTimeout(() => {
      realtimeRefreshTimerRef.current = null
      void fetchBoard(activePipelineId)
    }, REALTIME_REFRESH_DEBOUNCE_MS)
  }, [activePipelineId, clearPendingLeadRefreshes, fetchBoard])

  /** Bitta kartani serverdan olib, doskani lokal yangilaydi (butun doskani qayta yuklamasdan). */
  const refreshLeadCard = useCallback(async (leadId: string, previousStatus?: string | null) => {
    const generation = boardRequestIdRef.current
    try {
      const res = await fetch(buildLeadKanbanUrl(activePipelineId, { ...boardFiltersRef.current, leadId }))
      if (!res.ok) throw new Error('Failed to refresh lead card')
      const data = await readKanbanResponse(res)
      // Shu orada to'liq yangilash yoki voronka almashgan bo'lsa — eskirgan javobni tashlaymiz.
      if (generation !== boardRequestIdRef.current) return

      const card = data.leads.find((lead) => lead.id === leadId) ?? null
      if (card && !columnsRef.current.some((column) => column.id === card.status)) {
        // Karta doskada hali yo'q ustunga tegishli (masalan, yangi bosqich) — to'liq yangilaymiz.
        scheduleFullRefresh()
        return
      }

      // Lid yuklanmagan sahifada bo'lsa, qaysi ustundan ketganini, kartasi yo'qolgan bo'lsa, bitimga o'tgan yoki
      // o'chirilganini bilmaymiz — jami sonlarni serverdan olamiz.
      let statuses: LeadStatus[] = []
      if (
        !card ||
        (columnsRef.current.some((column) => column.hasMore) &&
          !columnsRef.current.some((column) => column.leads.some((lead) => lead.id === leadId)))
      ) {
        const totalsRes = await fetch(buildLeadKanbanUrl(activePipelineId, { ...boardFiltersRef.current, limit: '1' }))
        if (!totalsRes.ok) throw new Error('Failed to refresh lead totals')
        statuses = (await readKanbanResponse(totalsRes)).statuses
        if (generation !== boardRequestIdRef.current) return
      }
      setColumns((prev) => applyLeadColumnTotals(applyLeadCardUpdate(prev, leadId, card, previousStatus), statuses))
    } catch (err) {
      if (generation !== boardRequestIdRef.current) return
      console.error('[LeadsBoard] Lid kartasini yangilashda xatolik:', err)
      scheduleFullRefresh()
    }
  }, [activePipelineId, scheduleFullRefresh])

  const handleLeadRealtimeEvent = useCallback((event?: LeadUpdatedEvent) => {
    const leadId = event && typeof event.leadId === 'string' && event.leadId ? event.leadId : null
    if (!leadId) {
      scheduleFullRefresh()
      return
    }
    // To'liq yangilash allaqachon rejalashtirilgan — u bu lidni ham qamrab oladi.
    if (realtimeRefreshTimerRef.current) return

    const pendingRefreshes = leadRefreshTimersRef.current
    const pending = pendingRefreshes.get(leadId)
    if (pending) {
      clearTimeout(pending.timer)
    } else if (pendingRefreshes.size >= MAX_PENDING_LEAD_CARD_REFRESHES) {
      scheduleFullRefresh()
      return
    }

    // Debounce oynasidagi eng birinchi previousStatus — lidning shu oynagacha bo'lgan ustuni.
    const previousStatus = pending && pending.previousStatus !== undefined
      ? pending.previousStatus
      : event?.previousStatus
    const timer = setTimeout(() => {
      leadRefreshTimersRef.current.delete(leadId)
      void refreshLeadCard(leadId, previousStatus)
    }, REALTIME_REFRESH_DEBOUNCE_MS)
    pendingRefreshes.set(leadId, { timer, previousStatus })
  }, [refreshLeadCard, scheduleFullRefresh])

  usePusher({
    workspaceId,
    enabled: Boolean(workspaceId),
    onLeadUpdate: (event) => {
      // Ochiq oyna faqat serverdan kelgan xabarda yangilanadi, doskaning o'z yangilanishida emas
      if (!event.leadId || event.leadId === selectedLeadId) setOpenLeadChangeCount((count) => count + 1)
      handleLeadRealtimeEvent(event)
    },
  })

  useEffect(() => {
    return () => {
      if (realtimeRefreshTimerRef.current) {
        clearTimeout(realtimeRefreshTimerRef.current)
        realtimeRefreshTimerRef.current = null
      }
      clearPendingLeadRefreshes()
    }
  }, [clearPendingLeadRefreshes])

  const setColumnLoadingMore = useCallback((columnId: string, loading: boolean) => {
    const next = new Set(loadingMoreColumnIdsRef.current)
    if (loading) {
      next.add(columnId)
    } else {
      next.delete(columnId)
    }
    loadingMoreColumnIdsRef.current = next
    setLoadingMoreColumnIds(next)
  }, [])

  const loadMoreColumn = useCallback(async (columnId: string) => {
    const column = columnsRef.current.find((item) => item.id === columnId)
    if (!column?.hasMore || loadingMoreColumnIdsRef.current.has(columnId)) return
    // Hozir oxirida turgan lid: server bergan kursor lidi shu orada boshqa joyga ko'chirilgan bo'lishi mumkin
    const cursor = column.leads[column.leads.length - 1]?.id

    const generation = boardRequestIdRef.current
    setColumnLoadingMore(columnId, true)
    try {
      const res = await fetch(
        buildLeadKanbanUrl(activePipelineId, {
          ...boardFiltersRef.current,
          status: columnId,
          ...(cursor ? { cursor } : {}),
        })
      )
      if (!res.ok) throw new Error('Failed to load more leads')
      const data = await readKanbanResponse(res)
      // To'liq yangilash sahifalarni qayta tiklagan bo'lsa, bu sahifa endi eskirgan.
      if (generation !== boardRequestIdRef.current) return
      const meta = data.statuses.find((status) => status.id === columnId)
      setColumns((prev) => appendLeadColumnPage(prev, columnId, meta, data.leads))
    } catch (err) {
      if (generation !== boardRequestIdRef.current) return
      console.error('[LeadsBoard] Qo\'shimcha lidlarni yuklashda xatolik:', err)
      toast.error("Qo'shimcha lidlarni yuklab bo'lmadi")
    } finally {
      setColumnLoadingMore(columnId, false)
    }
  }, [activePipelineId, setColumnLoadingMore])

  // Initial load: fetch pipelines first, then board
  useEffect(() => {
    void (async () => {
      const pipelineId = await fetchPipelines()
      await fetchBoard(pipelineId)
    })()
  }, [fetchPipelines, fetchBoard])

  const pipelinesFailed = pipelines.length === 0 && !hasNoPipeline
  const retryLoad = async () => {
    await fetchBoard(pipelinesFailed ? await fetchPipelines() : activePipelineId)
  }

  // Quyidagi qayta yuklash effektidan oldin turishi shart: u yangi filtrni shu yerdan o'qiydi
  useEffect(() => {
    boardFiltersRef.current = {
      ...(debouncedSearch ? { q: debouncedSearch } : {}),
      ...(leadSourceFilter !== 'all' ? { leadSourceId: leadSourceFilter } : {}),
    }
  }, [debouncedSearch, leadSourceFilter])

  // Reload board when active pipeline or filters change (skip on initial undefined)
  const isFirstRender = useRef(true)
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false
      return
    }
    void fetchBoard(activePipelineId)
  }, [activePipelineId, debouncedSearch, leadSourceFilter, fetchBoard])

  useEffect(() => {
    fetch('/api/lead-sources', { credentials: 'include' })
      .then((res) => res.json())
      .then((data: { sources?: LeadSourceFilterOption[] }) => {
        if (Array.isArray(data.sources)) setLeadSourceOptions(data.sources)
      })
      .catch(() => setLeadSourceOptions([]))
  }, [])

  useEffect(() => {
    columnsRef.current = columns
  }, [columns])

  const handleCreateLeadStage = useCallback(async () => {
    setEditingStage(null)
    setEditingStageName('')
    setEditingStageColor('#FF7A3F')
    setIsStageDialogOpen(true)
  }, [])

  const openEditStage = useCallback((stage: LeadStatus) => {
    setEditingStage(stage)
    setEditingStageName(stage.name)
    setEditingStageColor(stage.color || '#FF7A3F')
    setIsStageDialogOpen(true)
  }, [])

  // Bosqichning voronkadagi o'rni: "Saralanmaganlar" ustuni 0, qolganlari 1 dan
  const editedStageIndex = columns.findIndex((column) =>
    editingStage ? column.id === editingStage.id : column.isConversion
  )
  const stageDialogPosition =
    (editedStageIndex === -1 ? columns.length : editedStageIndex) + (columns[0]?.id === 'UNASSIGNED' ? 0 : 1)

  const handleSaveStage = useCallback(async (value?: WorkflowBoardEditValue) => {
    const nextName = value?.title ?? editingStageName.trim()
    const nextColor = value?.color ?? editingStageColor

    if (!nextName.trim()) {
      toast.error("Bosqich nomini kiriting")
      return
    }
    if (!activePipelineId) {
      toast.error("Avval voronka tanlang")
      return
    }

    const nextOrder = value?.order === stageDialogPosition ? undefined : value?.order
    const currentStageId = editingStage?.id ?? 'new'
    setSavingStageId(currentStageId)
    try {
      if (editingStage) {
        await api.request(`/api/leads/stages/${editingStage.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: nextName.trim(),
            color: nextColor,
            order: nextOrder,
            pipelineId: activePipelineId,
          }),
        })
        toast.success("Bosqich yangilandi")
      } else {
        await api.request('/api/leads/stages', {
          method: 'POST',
          body: JSON.stringify({
            name: nextName.trim(),
            color: nextColor,
            order: nextOrder,
            pipelineId: activePipelineId,
          }),
        })
        toast.success("Yangi bosqich yaratildi")
      }
      setEditingStage(null)
      setIsStageDialogOpen(false)
      await fetchBoard(activePipelineId)
    } catch (err) {
      const message = resolveErrorToastMessage(err, "Bosqichni saqlab bo'lmadi")
      if (message) toast.error(message)
    } finally {
      setSavingStageId(null)
    }
  }, [editingStage, editingStageColor, editingStageName, fetchBoard, activePipelineId, stageDialogPosition])

  const handleDeleteStage = useCallback(async (stage: LeadStatus) => {
    if (!stage.isCustom) return
    if (!activePipelineId) {
      toast.error("Avval voronka tanlang")
      return
    }
    // Filtr yoqilganda ustun soni to'liq emas
    const leadsLabel = isFiltered || !stage.total ? 'Undagi lidlar' : `Undagi ${stage.total} ta lid`
    const confirmed = await confirmAsync({
      title: "Bosqichni o'chirish",
      message: `"${stage.name}" bosqichini o'chirmoqchimisiz? ${leadsLabel} o'chmaydi, shu voronkadagi boshqa ochiq bosqichga ko'chiriladi.`,
      confirmLabel: "O'chirish",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) {
      return
    }

    setDeletingStageId(stage.id)
    try {
      const response = await api.request<{ movedLeadsCount?: number; fallbackStageId?: string }>(`/api/leads/stages/${stage.id}`, {
        method: 'DELETE',
        body: JSON.stringify({ pipelineId: activePipelineId }),
      })
      const movedCount = response.movedLeadsCount ?? 0
      const targetTitle = columnsRef.current.find((column) => column.id === response.fallbackStageId)?.title
      toast.success(
        movedCount > 0
          ? `Bosqich o'chirildi, ${movedCount} ta lid ${targetTitle ? `"${targetTitle}" bosqichiga` : 'boshqa bosqichga'} ko'chirildi`
          : "Bosqich o'chirildi"
      )
      await fetchBoard(activePipelineId)
    } catch (err) {
      const message = resolveErrorToastMessage(err, "Bosqichni o'chirib bo'lmadi")
      if (message) toast.error(message)
    } finally {
      setDeletingStageId(null)
    }
  }, [confirmAsync, fetchBoard, activePipelineId, isFiltered])
  const toggleCollapsedStage = useCallback((stageId: string) => {
    setCollapsedStageIds((current) => {
      const next = new Set(current)
      if (next.has(stageId)) {
        next.delete(stageId)
      } else {
        next.add(stageId)
      }
      return next
    })
  }, [])

  const leadsById = useMemo(() => {
    const map = new Map<string, Lead>()
    for (const col of columns) for (const l of col.leads) map.set(l.id, l)
    return map
  }, [columns])

  const findColumnId = (id: string) => {
    const currentColumns = columnsRef.current
    // Ustunning bo'sh joyi yoki yig'ilgan ustun ustida over.id — `workflow-column:<id>`
    const columnId = getWorkflowColumnId(id) ?? id
    return (
      currentColumns.find((col) => col.leads.some((l) => l.id === id))?.id ||
      currentColumns.find((col) => col.id === columnId)?.id
    )
  }

  const handleDragStart = (event: DragStartEvent) => {
    if (event.active.data.current?.type === 'WorkflowColumn') {
      return
    }
    const leadId = String(event.active.id)
    const lead = leadsById.get(leadId)
    const column = columnsRef.current.find((col) => col.leads.some((item) => item.id === leadId))
    if (lead && column) {
      setActiveLead(lead)
      dragOriginRef.current = {
        leadId,
        columnId: column.id,
        index: column.leads.findIndex((item) => item.id === leadId),
      }
    }
  }

  /** Sudrash holatini tozalaydi va kartaning boshlang'ich joyini qaytaradi. */
  const finishDrag = () => {
    const origin = dragOriginRef.current
    dragOriginRef.current = null
    setActiveLead(null)
    return origin
  }

  const restoreDraggedLead = (origin: LeadDragOrigin) => {
    setColumns((prev) => returnLeadToColumn(prev, origin))
  }

  const handleDragOver = (event: DragOverEvent) => {
    const { active, over } = event
    if (!over) return

    const activeId = String(active.id)
    const overId = String(over.id)
    if (active.data.current?.type === 'WorkflowColumn') return

    const activeColumnId = findColumnId(activeId)
    const overColumnId = findColumnId(overId)

    if (!activeColumnId || !overColumnId || activeColumnId === overColumnId) return
    // "Bitimga o'tdi" ustuni oddiy drop maqsadi emas — kartani u yerga vizual ko'chirmaymiz.
    if (columnsRef.current.find((col) => col.id === overColumnId)?.isConversion) return

    setColumns((prev) => {
      const activeCol = prev.find((col) => col.id === activeColumnId)
      const overCol = prev.find((col) => col.id === overColumnId)
      if (!activeCol || !overCol) return prev

      const activeIndex = activeCol.leads.findIndex((i) => i.id === activeId)
      const overIndex = overCol.leads.findIndex((i) => i.id === overId)

      const moved = activeCol.leads[activeIndex]
      if (!moved) return prev

      const newActiveLeads = activeCol.leads.filter((item) => item.id !== activeId)
      const newOverLeads = [...overCol.leads]
      newOverLeads.splice(overIndex >= 0 ? overIndex : newOverLeads.length, 0, { ...moved, status: overColumnId })

      return prev.map((col) => {
        if (col.id === activeColumnId) return { ...col, leads: newActiveLeads }
        if (col.id === overColumnId) return { ...col, leads: newOverLeads }
        return col
      })
    })
  }

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event
    const activeId = String(active.id)
    const overId = over ? String(over.id) : null
    const activeColumnDragId = getWorkflowColumnId(activeId)
    const overColumnId = overId ? findColumnId(overId) : null
    // So'rov javobini kutmasdan tozalanadi: aks holda u kelguncha boshlangan keyingi sudrash uzilardi
    const origin = finishDrag()

    if (activeColumnDragId) {
      const activeIndex = columnsRef.current.findIndex((column) => column.id === activeColumnDragId)
      const overIndex = columnsRef.current.findIndex((column) => column.id === overColumnId)
      if (!activePipelineId || activeIndex < 0 || overIndex < 0 || activeIndex === overIndex) return

      const reorderedColumns = arrayMove(columnsRef.current, activeIndex, overIndex)
      setColumns(reorderedColumns)
      try {
        await api.request('/api/leads/stages/reorder', {
          method: 'POST',
          body: JSON.stringify({
            pipelineId: activePipelineId,
            orderedIds: reorderedColumns.map((column) => column.id),
          }),
        })
      } catch (err) {
        console.error('[LeadsBoard] Bosqich tartibini saqlashda xatolik:', err)
        const message = resolveErrorToastMessage(err, "Bosqich tartibini saqlab bo'lmadi")
        if (message) toast.error(message)
      }
      await fetchBoard(activePipelineId)
      return
    }

    if (!origin) return
    const sourceColumnId = origin.columnId
    if (!overColumnId) {
      restoreDraggedLead(origin)
      return
    }
    // Ustunning o'ziga (kartalardan pastga) tashlansa — karta oxiriga o'tadi
    const findOverIndex = (column: LeadColumn) => {
      if (!overId) return -1
      const isOverColumn = (getWorkflowColumnId(overId) ?? overId) === column.id
      return isOverColumn ? column.leads.length - 1 : column.leads.findIndex((lead) => lead.id === overId)
    }

    if (sourceColumnId !== overColumnId) {
      const targetColumn = columnsRef.current.find((column) => column.id === overColumnId)
      if (targetColumn?.isConversion) {
        // Konvertatsiya faqat POST /api/leads/:id/convert orqali (bitim yaratiladi) —
        // statusni PATCH qilmaymiz, lid kartasini ochib, foydalanuvchini yo'naltiramiz.
        restoreDraggedLead(origin)
        setSelectedLeadId(activeId)
        toast.info(CONVERSION_DROP_HINT)
        return
      }
      // Karta sudrash paytida nishon ustuniga o'tib bo'lgan (handleDragOver) — tashlangan joyi ham saqlanadi
      const targetLeads = targetColumn?.leads ?? []
      const fromIndex = targetLeads.findIndex((lead) => lead.id === activeId)
      const toIndex = targetColumn ? findOverIndex(targetColumn) : -1
      const orderedLeads = fromIndex >= 0 && toIndex >= 0 ? arrayMove(targetLeads, fromIndex, toIndex) : null
      if (orderedLeads && fromIndex !== toIndex) {
        setColumns((prev) =>
          prev.map((column) => (column.id === overColumnId ? { ...column, leads: orderedLeads } : column))
        )
      }
      try {
        await api.request(`/api/leads/${activeId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            status: overColumnId,
            pipelineId: activePipelineId,
            ...(orderedLeads ? { afterLeadId: orderedLeads[toIndex - 1]?.id ?? null } : {}),
          })
        })
        setColumns((prev) => commitLeadColumnMove(prev, activeId, sourceColumnId, overColumnId))
        toast.success('Lid holati yangilandi')
        // Butun doskani qayta yuklamasdan, faqat shu kartani server bilan sinxronlaymiz.
        handleLeadRealtimeEvent({ leadId: activeId, previousStatus: overColumnId })
      } catch (err) {
        console.error('[LeadsBoard] Lid holati o\'zgartirishda xatolik:', err)
        restoreDraggedLead(origin)
        const message = resolveErrorToastMessage(err, 'Xatolik yuz berdi')
        if (message) toast.error(message)
      }
      return
    }

    if (isFiltered && overId !== activeId) {
      // Filtrlangan ro'yxat tartibini saqlash ko'rinmayotgan lidlarning o'rnini buzadi
      restoreDraggedLead(origin)
      toast.info(REORDER_WHILE_FILTERED_HINT)
      return
    }

    const restoredColumns = returnLeadToColumn(columnsRef.current, origin)
    const sourceColumn = restoredColumns.find((column) => column.id === sourceColumnId)
    if (!sourceColumn) return

    const activeIndex = sourceColumn.leads.findIndex((lead) => lead.id === activeId)
    const overIndex = findOverIndex(sourceColumn)
    if (activeIndex < 0 || overIndex < 0 || activeIndex === overIndex) {
      setColumns(restoredColumns)
      return
    }

    const reorderedLeads = arrayMove(sourceColumn.leads, activeIndex, overIndex)
    setColumns(
      restoredColumns.map((column) => (column.id === sourceColumnId ? { ...column, leads: reorderedLeads } : column))
    )
    try {
      // Bitta so'rov: faqat boardOrder o'zgaradi (egasi/bo'limi emas). Lokal tartib allaqachon
      // qo'llangan, shuning uchun muvaffaqiyatda doskani qayta yuklamaymiz.
      await api.request('/api/leads/reorder', {
        method: 'POST',
        body: JSON.stringify({
          leadId: activeId,
          afterLeadId: reorderedLeads[overIndex - 1]?.id ?? null,
          pipelineId: activePipelineId,
        }),
      })
    } catch (err) {
      console.error('[LeadsBoard] Lid tartibini saqlashda xatolik:', err)
      await fetchBoard(activePipelineId)
      const message = resolveErrorToastMessage(err, "Lid tartibini saqlab bo'lmadi")
      if (message) toast.error(message)
    }
  }

  const handleDragCancel = (_event: DragCancelEvent) => {
    const origin = finishDrag()
    if (origin) restoreDraggedLead(origin)
  }

  const handleExportLeads = async () => {
    if (isExportingRef.current) return
    isExportingRef.current = true
    const toastId = toast.loading('Eksport tayyorlanmoqda...')
    const filters = boardFiltersRef.current
    let exportColumns: LeadColumn[]
    try {
      exportColumns = await loadAllLeadBoardColumns<Lead>(async (params) => {
        const res = await fetch(
          buildLeadKanbanUrl(activePipelineId, { ...filters, limit: String(LEAD_KANBAN_MAX_PAGE_SIZE), ...params })
        )
        if (!res.ok) throw new Error('Failed to export leads')
        return readKanbanResponse(res)
      })
    } catch (err) {
      console.error('[LeadsBoard] Lidlarni eksport qilishda xatolik:', err)
      toast.error('Eksportda xatolik', { id: toastId })
      return
    } finally {
      isExportingRef.current = false
    }

    const rows = exportColumns.flatMap((column) =>
      column.leads.map((lead) => [
        lead.id,
        column.title,
        lead.title,
        // Inbox lidlarida ism va telefon faqat bog'langan mijozda turadi
        lead.name || lead.contact?.name || '',
        lead.phone || lead.contact?.phone || '',
        lead.email || lead.contact?.email || '',
        lead.owner?.name ?? '',
        format(new Date(lead.createdAt), 'yyyy-MM-dd HH:mm'),
      ])
    )

    const csvRows = [
      ['ID', 'Bosqich', 'Sarlavha', 'F.I.O', 'Telefon', 'Email', "Mas'ul", 'Yaratilgan'],
      ...rows,
    ]
      .map((row) => row.map((cell) => escapeCsvCell(cell)).join(','))
      .join('\n')

    // BOM: usiz Excel faylni UTF-8 deb tanimaydi, kirill va o'zbek harflari buziladi
    const blob = new Blob(['\uFEFF', csvRows], { type: 'text/csv;charset=utf-8;' })
    const url = window.URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `leads-${new Date().toLocaleDateString('sv-SE')}.csv`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    window.URL.revokeObjectURL(url)
    toast.success('Eksport muvaffaqiyatli yakunlandi', { id: toastId })
  }

  if (isLoading && columns.length === 0) {
    return <BoardLoadingSkeleton title="Lidlar" />
  }

  // Server jami sonlari (yuklanmagan sahifalar ham hisobga olinadi). Bitimga o'tgan lidlar ochiq lid emas.
  const totalLeads = columns.reduce(
    (count, column) => count + (column.isConversion ? 0 : Math.max(column.total, column.leads.length)),
    0
  )

  const boardActions = [
    ...(canCreateStage
      ? [{ label: "Bosqich qo'shish", icon: <Plus className="h-4 w-4" />, onClick: () => void handleCreateLeadStage() }]
      : []),
    ...(canViewAutomations
      ? [{
          label: 'Robotlar',
          icon: <Bot className="h-4 w-4" />,
          onClick: () => {
            setAutomationStageId(columns[0]?.id ?? null)
            setIsAutomationOpen(true)
          },
        }]
      : []),
    ...(canExportLeads
      ? [{ label: 'Eksport qilish', icon: <Download className="h-4 w-4" />, onClick: () => void handleExportLeads() }]
      : []),
  ]

  return (
    <Card className="flex h-full flex-col overflow-hidden rounded-2xl border-neutral-200/70 bg-neutral-100/45 shadow-sm backdrop-blur-2xl dark:border-neutral-800/80 dark:bg-neutral-900/45">
      <CardHeader className="gap-2 border-b border-neutral-200/70 px-3 dark:border-neutral-800/80">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <div className="relative">
              <CardTitle className="text-base text-neutral-950 dark:text-neutral-50">Lidlar</CardTitle>
              <span className="absolute -top-3 -right-5 inline-flex h-5 min-w-5 items-center justify-center rounded-full border border-neutral-200 bg-neutral-50 px-1 text-[10px] font-bold text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-200">
                {totalLeads}
              </span>
            </div>
          </div>

          {pipelines.length > 0 && (
            <Select value={activePipelineId || ''} onValueChange={setActivePipelineId}>
              <SelectTrigger className="h-8 min-w-44 rounded-xl border-neutral-200/70 bg-neutral-50/78 text-sm shadow-none dark:border-neutral-800 dark:bg-neutral-950/70 ml-3.5">
                <SelectValue placeholder="Voronka tanlang" />
              </SelectTrigger>
              <SelectContent className="rounded-2xl border-neutral-200/70 bg-neutral-50/95 backdrop-blur-xl dark:border-neutral-800 dark:bg-neutral-950/95">
                {pipelines.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <Select value={leadSourceFilter} onValueChange={setLeadSourceFilter}>
            <SelectTrigger className="h-8 min-w-36 rounded-xl border-neutral-200/70 bg-neutral-50/78 text-sm shadow-none dark:border-neutral-800 dark:bg-neutral-950/70">
              <SelectValue placeholder="Manba" />
            </SelectTrigger>
            <SelectContent className="rounded-2xl border-neutral-200/70 bg-neutral-50/95 backdrop-blur-xl dark:border-neutral-800 dark:bg-neutral-950/95">
              <SelectItem value="all">Barcha manbalar</SelectItem>
              {leadSourceOptions.map((source) => (
                <SelectItem key={source.id} value={source.id}>
                  {source.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="relative ml-auto w-full max-w-70 flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500 dark:text-neutral-400"
              size={16}
            />
            <Input
              type="text"
              placeholder="Lidlar bo‘yicha qidiruv"
              aria-label="Lidlar bo‘yicha qidiruv"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-8 rounded-xl border-neutral-200/70 bg-neutral-50/75 pl-9 text-sm shadow-none dark:border-neutral-800 dark:bg-neutral-950/70"
            />
          </div>

          <div className="relative flex flex-wrap items-center gap-2 max-sm:w-full">
            {canCreateStage || canViewAutomations || canExportLeads ? (
              <SplitActionButton className="w-32" mainLabel="Amallar" items={boardActions} />
            ) : null}
            {canCreateLead ? (
              <Button
                size="sm"
                onClick={() => {
                  setCreateInitialStageId(null)
                  setIsCreateModalOpen(true)
                }}
                className="h-8 rounded-xl px-3 text-sm font-semibold shadow-none"
              >
                <Plus size={16} className="mr-2" />
                Yangi lid
              </Button>
            ) : null}
          </div>
        </div>
        {hasNoPipeline ? (
          <div role="status" className="flex flex-wrap items-center gap-2 text-sm text-neutral-600 dark:text-neutral-300">
            <span>Lid voronkasi yo&apos;q: bosqichlar va robotlarni sozlash uchun avval voronka kerak.</span>
            {permissions?.pipelines?.create ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isCreatingPipeline}
                onClick={() => void handleCreatePipeline()}
                className="h-8 rounded-xl"
              >
                {isCreatingPipeline ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Lid voronkasini yaratish
              </Button>
            ) : (
              <span>Administratorga murojaat qiling.</span>
            )}
          </div>
        ) : null}
      </CardHeader>

      <CardContent className="min-h-0 flex-1 overflow-hidden p-0">
        {(boardFailed || pipelinesFailed) && columns.length === 0 ? (
          <div
            role="alert"
            className="flex h-full min-h-64 flex-col items-center justify-center gap-3 px-6 text-center text-sm text-neutral-500 dark:text-neutral-400"
          >
            Lidlarni yuklashda xatolik yuz berdi
            <Button type="button" variant="outline" size="sm" onClick={() => void retryLoad()}>
              Qayta urinish
            </Button>
          </div>
        ) : (
        <DndContext
          key={dndKey}
          sensors={sensors}
          collisionDetection={workflowCardCollisionDetection}
          autoScroll={workflowAutoScroll}
          accessibility={dragAccessibility}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragEnd={handleDragEnd}
          onDragCancel={handleDragCancel}
        >
          <div className="flex h-full overflow-hidden bg-neutral-50/20 dark:bg-neutral-950/20">
            <div className="flex-1 overflow-x-auto overflow-y-hidden">
              <SortableContext
                items={columns.map((column) => workflowColumnSortableId(column.id))}
                strategy={horizontalListSortingStrategy}
              >
                <div className="flex min-h-full min-w-max gap-4 p-5 pt-0">
                {columns.map((col) => (
                  <SortableWorkflowKanbanColumn key={col.id} id={col.id}>
                    {(dragHandleProps) => (
                    <WorkflowKanbanColumnShell
                    accentColor={col.color}
                    className={cn(
                      'h-[calc(100vh-14rem)] min-h-128',
                      // Lid sudralayotganda konvertatsiya ustuni oddiy drop maqsadi emasligini ko'rsatamiz.
                      activeLead && col.isConversion && 'opacity-60'
                    )}
                    collapsed={collapsedStageIds.has(col.id)}
                    count={Math.max(col.total, col.leads.length)}
                    dragHandleProps={canEditStage ? dragHandleProps : undefined}
                    emptyLabel="Bu bosqichda hozircha lid yo'q."
                    onAdd={
                      col.isConversion || !canCreateLead
                        ? undefined
                        : () => {
                            setCreateInitialStageId(col.id)
                            setIsCreateModalOpen(true)
                          }
                    }
                    onCollapse={() => toggleCollapsedStage(col.id)}
                    title={col.title}
                    tone={resolveKanbanTone(col.color)}
                    menuItems={[
                      ...(canEditStage
                        ? [{
                            icon: <Pencil className="h-4 w-4" />,
                            label: 'Tahrirlash',
                            onSelect: () =>
                              openEditStage({
                                id: col.id,
                                name: col.title,
                                color: col.color,
                                order: col.order,
                                isCustom: col.isCustom,
                              }),
                          }]
                        : []),
                      ...(col.isCustom && !col.isConversion && canDeleteStage
                        ? [{
                            destructive: true,
                            disabled: deletingStageId === col.id,
                            icon: deletingStageId === col.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />,
                            label: "O'chirish",
                            onSelect: () =>
                              void handleDeleteStage({
                                id: col.id,
                                name: col.title,
                                color: col.color,
                                order: col.order,
                                isCustom: col.isCustom,
                                total: col.total,
                              }),
                          }]
                        : []),
                    ]}
                  >
                  {col.isConversion && col.total > 0 && col.leads.length === 0 ? (
                    <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                      Bitimga o&apos;tgan lidlar &quot;Bitimlar&quot; bo&apos;limida ko&apos;rinadi.
                    </p>
                  ) : null}
                  <DroppableColumnBody column={col}>
                    <SortableContext items={col.leads.map((l) => l.id)} strategy={verticalListSortingStrategy}>
                        <div className="flex flex-col gap-3">
                        {col.leads.map((lead) => (
                          <div key={lead.id} onClick={() => setSelectedLeadId(lead.id)}>
                            <SortableLeadItem
                              lead={lead}
                              showEducationDetails={isEducationEnabled}
                              disabled={!canEditLead}
                            />
                          </div>
                        ))}
                      </div>
                    </SortableContext>
                    {col.hasMore ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={loadingMoreColumnIds.has(col.id)}
                        onClick={() => void loadMoreColumn(col.id)}
                        className="mt-3 h-9 w-full rounded-xl border border-neutral-200/60 bg-neutral-50/35 text-[12px] font-semibold text-neutral-500 shadow-sm backdrop-blur-md hover:border-primary/25 hover:bg-primary/10 hover:text-primary-strong dark:border-neutral-800/80 dark:bg-neutral-900/45 dark:text-neutral-400 dark:hover:bg-primary/12 dark:hover:text-primary-strong"
                      >
                        {loadingMoreColumnIds.has(col.id) ? (
                          <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                        ) : null}
                        Yana yuklash
                      </Button>
                    ) : null}
                  </DroppableColumnBody>
                </WorkflowKanbanColumnShell>
                    )}
                  </SortableWorkflowKanbanColumn>
                ))}
                </div>
              </SortableContext>
            </div>
          </div>
          <WorkflowDragOverlay
            dropAnimation={{
              sideEffects: defaultDropAnimationSideEffects({ styles: { active: { opacity: '0.3' } } }),
            }}
          >
            {activeLead ? <LeadCard lead={activeLead} showEducationDetails={isEducationEnabled} /> : null}
          </WorkflowDragOverlay>
        </DndContext>
        )}
      </CardContent>

      {selectedLeadId && (
        <LeadDetailModal
          key={selectedLeadId}
          leadId={selectedLeadId}
          pipelineId={activePipelineId}
          leadPipelines={pipelines}
          changeCount={openLeadChangeCount}
          onClose={handleCloseDetail}
          onUpdated={() => handleLeadRealtimeEvent({ leadId: selectedLeadId })}
        />
      )}
      {isCreateModalOpen && (
        <CreateLeadModal
          pipelineId={activePipelineId}
          initialStageId={createInitialStageId}
          canAssignOwner={!!permissions?.leads?.edit_all}
          canCreateStage={canCreateStage}
          onClose={() => {
            setIsCreateModalOpen(false)
            setCreateInitialStageId(null)
          }}
          onCreated={() => void fetchBoard(activePipelineId)}
        />
      )}
      {activePipelineId && isAutomationOpen && (
        <StageAutomationModal
          stageId={automationStageId}
          pipelineId={activePipelineId}
          pipelineName={pipelines.find((p) => p.id === activePipelineId)?.name}
          stages={columns.map((column) => ({ id: column.id, name: column.title }))}
          isOpen={isAutomationOpen}
          onClose={() => setIsAutomationOpen(false)}
          entityType="lead"
        />
      )}
      <WorkflowBoardEditDialog
        open={isStageDialogOpen}
        dialogTitle={editingStage ? 'Bosqichni tahrirlash' : "Bosqich qo'shish"}
        initialTitle={editingStageName}
        initialColor={editingStageColor}
        initialOrder={stageDialogPosition}
        isSaving={savingStageId === (editingStage?.id ?? 'new')}
        onOpenChange={(open) => {
          setIsStageDialogOpen(open)
          if (!open) {
            setEditingStage(null)
            setEditingStageName('')
            setEditingStageColor('#FF7A3F')
          }
        }}
        onSave={(value) => void handleSaveStage(value)}
      />
    </Card>
  )
}

export const LeadsBoard = () => (
  <Suspense fallback={<BoardLoadingSkeleton title="Lidlar" showSpinner />}>
    <LeadsBoardInner />
  </Suspense>
)
