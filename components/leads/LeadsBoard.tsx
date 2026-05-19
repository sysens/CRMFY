'use client'

import React, { useEffect, useMemo, useState, useCallback, Suspense, useRef } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { Bot, Download, Loader2, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  DndContext,
  DragOverlay,
  closestCorners,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragStartEvent,
  type DragOverEvent,
  type DragEndEvent,
  useDroppable,
  defaultDropAnimationSideEffects,
  type DropAnimation,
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
import { api } from '@/lib/client/api'
import { resolveKanbanTone, WorkflowKanbanColumnShell } from '@/components/kanban/WorkflowKanbanColumnShell'
import { WorkflowBoardEditDialog, type WorkflowBoardEditValue } from '@/components/kanban/WorkflowBoardEditDialog'
import { StageAutomationModal } from '@/components/deals/StageAutomationModal'
import {
  getWorkflowColumnId,
  SortableWorkflowKanbanColumn,
  workflowColumnSortableId,
} from '@/components/kanban/SortableWorkflowKanbanColumn'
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

interface LeadStatus {
  id: string
  name: string
  color: string
  isCustom?: boolean
  order?: number
}

interface Pipeline {
  id: string
  name: string
}

interface KanbanResponse {
  statuses: LeadStatus[]
  leads: Lead[]
}

interface LeadColumn {
  id: string
  title: string
  color: string
  isCustom: boolean
  order: number
  leads: Lead[]
}

interface LeadBoardOrderUpdate {
  id: string
  boardOrder: number
}

interface LeadSourceFilterOption {
  id: string
  name: string
}

async function persistLeadOrderUpdates(updates: LeadBoardOrderUpdate[]) {
  await Promise.all(
    updates.map((update) =>
      api.request(`/api/leads/${update.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ boardOrder: update.boardOrder }),
      })
    )
  )
}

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

const SortableLeadItem = ({ lead }: { lead: Lead }) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: lead.id,
    data: { type: 'Lead', lead },
  })

  const style: React.CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
    opacity: isDragging ? 0.3 : 1,
    touchAction: 'none',
  }

  return (
    <div ref={setNodeRef} style={style} {...attributes} {...listeners}>
      <LeadCard lead={lead} />
    </div>
  )
}

const LEADS_PIPELINE_STORAGE_KEY = 'leads_active_pipeline_id'

function normalizeLeadSearchValue(value: string | null | undefined): string {
  return typeof value === 'string' ? value.toLowerCase() : ''
}

const LeadsBoardInner = () => {
  const { confirmAsync } = useConfirmDialog()
  const [columns, setColumns] = useState<LeadColumn[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [activeLead, setActiveLead] = useState<Lead | null>(null)
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null)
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
  const [dragSourceColumnId, setDragSourceColumnId] = useState<string | null>(null)
  const dragColumnsSnapshotRef = useRef<LeadColumn[] | null>(null)
  const columnsRef = useRef<LeadColumn[]>([])
  const realtimeRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const boardRequestIdRef = useRef(0)
  const [workspaceId, setWorkspaceId] = useState<string | null>(null)

  // Pipeline selector state
  const [pipelines, setPipelines] = useState<Pipeline[]>([])
  const [activePipelineId, setActivePipelineIdState] = useState<string | null>(null)
  const [leadSourceFilter, setLeadSourceFilter] = useState('all')

  const searchParams = useSearchParams()
  const router = useRouter()
  const urlLeadId = searchParams?.get('id')

  useEffect(() => {
    if (urlLeadId) {
      setSelectedLeadId(urlLeadId)
    }
  }, [urlLeadId])

  const handleCloseDetail = () => {
    setSelectedLeadId(null)
    if (urlLeadId) {
      const params = new URLSearchParams(searchParams?.toString() ?? '')
      params.delete('id')
      router.replace(`/leads${params.toString() ? `?${params.toString()}` : ''}`)
    }
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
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
      if (!res.ok) return
      const body = await res.json().catch(() => ({}))
      const list: Pipeline[] = body.pipelines || []
      setPipelines(list)
      // Restore saved pipeline or pick first
      const saved = (() => { try { return localStorage.getItem(LEADS_PIPELINE_STORAGE_KEY) } catch { return null } })()
      const validSaved = saved && list.some((p) => p.id === saved) ? saved : null
      const initial = validSaved ?? list[0]?.id ?? null
      setActivePipelineIdState(initial)
      return initial
    } catch {
      return null
    }
  }, [])

  const fetchBoard = useCallback(async (pipelineId?: string | null) => {
    const requestId = boardRequestIdRef.current + 1
    boardRequestIdRef.current = requestId
    setIsLoading(true)
    try {
      const params = new URLSearchParams()
      if (pipelineId) params.set('pipelineId', pipelineId)
      const res = await fetch(`/api/leads/kanban${params.toString() ? `?${params.toString()}` : ''}`)
      if (!res.ok) throw new Error('Failed to fetch leads')
        const data: KanbanResponse = await res.json()
        
        const mappedColumns: LeadColumn[] = data.statuses.map((status: LeadStatus, index: number) => ({
          id: status.id,
          title: status.name,
          color: status.color,
          isCustom: Boolean(status.isCustom),
          order: status.order ?? index,
          leads: data.leads.filter((l: Lead) => l.status === status.id)
        }))
      
      if (requestId !== boardRequestIdRef.current) return
      setColumns(mappedColumns)
    } catch (err) {
      if (requestId !== boardRequestIdRef.current) return
      console.error('Failed to fetch leads:', err)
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

  const scheduleRealtimeRefresh = useCallback((_event?: LeadUpdatedEvent) => {
    if (realtimeRefreshTimerRef.current) {
      clearTimeout(realtimeRefreshTimerRef.current)
    }
    realtimeRefreshTimerRef.current = setTimeout(() => {
      realtimeRefreshTimerRef.current = null
      void fetchBoard(activePipelineId)
    }, 250)
  }, [activePipelineId, fetchBoard])

  usePusher({
    workspaceId,
    enabled: Boolean(workspaceId),
    onLeadUpdate: scheduleRealtimeRefresh,
  })

  useEffect(() => {
    return () => {
      if (realtimeRefreshTimerRef.current) {
        clearTimeout(realtimeRefreshTimerRef.current)
        realtimeRefreshTimerRef.current = null
      }
    }
  }, [])

  // Initial load: fetch pipelines first, then board
  useEffect(() => {
    void (async () => {
      const pipelineId = await fetchPipelines()
      await fetchBoard(pipelineId)
    })()
  }, [fetchPipelines, fetchBoard])

  // Reload board when active pipeline changes (skip on initial undefined)
  const isFirstRender = useRef(true)
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false
      return
    }
    void fetchBoard(activePipelineId)
  }, [activePipelineId, fetchBoard])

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

    const currentStageId = editingStage?.id ?? 'new'
    setSavingStageId(currentStageId)
    try {
      if (editingStage) {
        await api.request(`/api/leads/stages/${editingStage.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: nextName.trim(),
            color: nextColor,
            order: value?.order,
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
            order: value?.order,
            pipelineId: activePipelineId,
          }),
        })
        toast.success("Yangi bosqich yaratildi")
      }
      setEditingStage(null)
      setIsStageDialogOpen(false)
      await fetchBoard(activePipelineId)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Bosqichni yangilab bo'lmadi")
    } finally {
      setSavingStageId(null)
    }
  }, [editingStage, editingStageColor, editingStageName, fetchBoard, activePipelineId])

  const handleDeleteStage = useCallback(async (stage: LeadStatus) => {
    if (!stage.isCustom) return
    if (!activePipelineId) {
      toast.error("Avval voronka tanlang")
      return
    }
    const confirmed = await confirmAsync({
      title: "Bosqichni o'chirish",
      message: `"${stage.name}" bosqichini o'chirmoqchimisiz?`,
      confirmLabel: "O'chirish",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) {
      return
    }

    setDeletingStageId(stage.id)
    try {
      const response = await api.request<{ movedLeadsCount?: number }>(`/api/leads/stages/${stage.id}`, {
        method: 'DELETE',
        body: JSON.stringify({ pipelineId: activePipelineId }),
      })
      const movedCount = response.movedLeadsCount ?? 0
      toast.success(
        movedCount > 0
          ? `Bosqich o'chirildi, ${movedCount} ta lid boshqa bosqichga ko'chirildi`
          : "Bosqich o'chirildi"
      )
      await fetchBoard(activePipelineId)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Bosqichni o'chirib bo'lmadi")
    } finally {
      setDeletingStageId(null)
    }
  }, [confirmAsync, fetchBoard, activePipelineId])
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

  const leadSourceOptions = useMemo<LeadSourceFilterOption[]>(() => {
    const sources = new Map<string, LeadSourceFilterOption>()
    for (const column of columns) {
      for (const lead of column.leads) {
        if (lead.leadSource?.id) {
          sources.set(lead.leadSource.id, {
            id: lead.leadSource.id,
            name: lead.leadSource.name,
          })
        }
      }
    }
    return Array.from(sources.values()).sort((first, second) => first.name.localeCompare(second.name))
  }, [columns])

  useEffect(() => {
    if (leadSourceFilter === 'all') return
    if (!leadSourceOptions.some((source) => source.id === leadSourceFilter)) {
      setLeadSourceFilter('all')
    }
  }, [leadSourceFilter, leadSourceOptions])

  const filteredColumns = useMemo(() => {
    const q = searchQuery.toLowerCase()
    return columns.map(col => ({
      ...col,
      leads: col.leads.filter((lead) => {
        const matchesSource = leadSourceFilter === 'all' || lead.leadSource?.id === leadSourceFilter
        const matchesSearch =
          !q ||
          normalizeLeadSearchValue(lead.title).includes(q) ||
          normalizeLeadSearchValue(lead.name).includes(q) ||
          normalizeLeadSearchValue(lead.phone).includes(q) ||
          normalizeLeadSearchValue(lead.email).includes(q)
        return matchesSource && matchesSearch
      })
    }))
  }, [columns, leadSourceFilter, searchQuery])

  const findColumnId = (id: string) => {
    const currentColumns = columnsRef.current
    return (
      currentColumns.find((col) => col.leads.some((l) => l.id === id))?.id ||
      currentColumns.find((col) => col.id === id)?.id
    )
  }

  const handleDragStart = (event: DragStartEvent) => {
    if (event.active.data.current?.type === 'WorkflowColumn') {
      return
    }
    const lead = leadsById.get(String(event.active.id))
    if (lead) {
      setActiveLead(lead)
      dragColumnsSnapshotRef.current = columns.map((column) => ({
        ...column,
        leads: [...column.leads],
      }))
      setDragSourceColumnId(findColumnId(String(event.active.id)) || null)
    }
  }

  const restoreDragSnapshot = useCallback(() => {
    const snapshot = dragColumnsSnapshotRef.current
    if (!snapshot) return
    setColumns(
      snapshot.map((column) => ({
        ...column,
        leads: [...column.leads],
      }))
    )
  }, [])

  const cleanupDragState = useCallback(() => {
    setActiveLead(null)
    setDragSourceColumnId(null)
    dragColumnsSnapshotRef.current = null
  }, [])

  const handleDragOver = (event: DragOverEvent) => {
    const { active, over } = event
    if (!over) return

    const activeId = String(active.id)
    const overId = String(over.id)
    if (active.data.current?.type === 'WorkflowColumn') return

    const activeColumnId = findColumnId(activeId)
    const overColumnId = findColumnId(overId)

    if (!activeColumnId || !overColumnId || activeColumnId === overColumnId) return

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
    const overColumnDragId = overId ? getWorkflowColumnId(overId) : null

    if (activeColumnDragId && overColumnDragId) {
      if (activeColumnDragId === overColumnDragId) {
        cleanupDragState()
        return
      }

      const activeIndex = columnsRef.current.findIndex((column) => column.id === activeColumnDragId)
      const overIndex = columnsRef.current.findIndex((column) => column.id === overColumnDragId)
      if (activeIndex < 0 || overIndex < 0) {
        cleanupDragState()
        return
      }

      const reorderedColumns = arrayMove(columnsRef.current, activeIndex, overIndex)
      setColumns(reorderedColumns)
      if (!activePipelineId) {
        cleanupDragState()
        return
      }
      try {
        await Promise.all(
          reorderedColumns.map((column, index) =>
            api.request(`/api/leads/stages/${column.id}`, {
              method: 'PATCH',
              body: JSON.stringify({
                color: column.color,
                name: column.title,
                order: index,
                pipelineId: activePipelineId,
              }),
            })
          )
        )
        await fetchBoard(activePipelineId)
      } catch (err) {
        console.error('[LeadsBoard] Bosqich tartibini saqlashda xatolik:', err)
        await fetchBoard(activePipelineId)
        toast.error("Bosqich tartibini saqlab bo'lmadi")
      }
      cleanupDragState()
      return
    }

    const overColumnId = over ? findColumnId(String(over.id)) : null
    const sourceColumnId = dragSourceColumnId
    const restoreSnapshotWithReorder = () => {
      const snapshot = dragColumnsSnapshotRef.current
      if (!snapshot || !sourceColumnId) {
        restoreDragSnapshot()
        return
      }

      const snapshotSourceColumn = snapshot.find((column) => column.id === sourceColumnId)
      if (!snapshotSourceColumn) {
        restoreDragSnapshot()
        return
      }

      const activeIndex = snapshotSourceColumn.leads.findIndex((lead) => lead.id === activeId)
      const overIndex = overId
        ? snapshotSourceColumn.leads.findIndex((lead) => lead.id === overId)
        : -1

      if (activeIndex < 0 || overIndex < 0 || activeIndex === overIndex) {
        restoreDragSnapshot()
        return
      }

      setColumns(
        snapshot.map((column) =>
          column.id === sourceColumnId
            ? {
                ...column,
                leads: arrayMove(snapshotSourceColumn.leads, activeIndex, overIndex),
              }
            : {
                ...column,
                leads: [...column.leads],
              }
        )
      )
    }

    if (sourceColumnId && overColumnId && sourceColumnId !== overColumnId) {
      try {
        await api.request(`/api/leads/${activeId}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: overColumnId, pipelineId: activePipelineId })
        })
        toast.success('Lid holati yangilandi')
        await fetchBoard(activePipelineId)
        setDndKey((k) => k + 1)
      } catch (err) {
        console.error('[LeadsBoard] Lid holati o\'zgartirishda xatolik:', err)
        restoreDragSnapshot()
        toast.error('Xatolik yuz berdi')
      }
    } else if (sourceColumnId && overColumnId && sourceColumnId === overColumnId) {
      restoreSnapshotWithReorder()
      const snapshot = dragColumnsSnapshotRef.current
      const sourceColumn = snapshot?.find((column) => column.id === sourceColumnId)
      if (!snapshot || !sourceColumn) {
        cleanupDragState()
        return
      }

      const activeIndex = sourceColumn.leads.findIndex((lead) => lead.id === activeId)
      const overIndex = overId
        ? sourceColumn.leads.findIndex((lead) => lead.id === overId)
        : -1

      if (activeIndex >= 0 && overIndex >= 0 && activeIndex !== overIndex) {
        const reorderedLeads = arrayMove(sourceColumn.leads, activeIndex, overIndex)
        try {
          await persistLeadOrderUpdates(
            reorderedLeads.map((lead, index) => ({
              id: lead.id,
              boardOrder: index,
            }))
          )
          await fetchBoard(activePipelineId)
        } catch (err) {
          console.error('[LeadsBoard] Lid tartibini saqlashda xatolik:', err)
          await fetchBoard(activePipelineId)
          toast.error("Lid tartibini saqlab bo'lmadi")
        }
      }
    } else if (sourceColumnId) {
      restoreDragSnapshot()
    }

    cleanupDragState()
  }

  const handleDragCancel = (_event: DragCancelEvent) => {
    restoreDragSnapshot()
    cleanupDragState()
  }

  const handleExportLeads = useCallback(() => {
    const rows = filteredColumns.flatMap((column) =>
      column.leads.map((lead) => [
        lead.id,
        column.title,
        lead.title,
        lead.name ?? '',
        lead.phone ?? '',
        lead.email ?? '',
        lead.owner?.name ?? '',
        new Date(lead.createdAt).toISOString(),
      ])
    )

    const csvRows = [
      ['ID', 'Bosqich', 'Sarlavha', 'F.I.O', 'Telefon', 'Email', "Mas'ul", 'Yaratilgan'],
      ...rows,
    ]
      .map((row) => row.map((cell) => escapeCsvCell(cell)).join(','))
      .join('\n')

    const blob = new Blob([csvRows], { type: 'text/csv;charset=utf-8;' })
    const url = window.URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `leads-${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    window.URL.revokeObjectURL(url)
  }, [filteredColumns])

  if (isLoading && columns.length === 0) {
    return <BoardLoadingSkeleton title="Lidlar" />
  }

  const totalLeads = columns.reduce((count, column) => count + column.leads.length, 0)
  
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
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-8 rounded-xl border-neutral-200/70 bg-neutral-50/75 pl-9 text-sm shadow-none dark:border-neutral-800 dark:bg-neutral-950/70"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SplitActionButton
              className="w-32"
              mainLabel="Amallar"
              items={[
                { label: "Bosqich qo'shish", icon: <Plus className="h-4 w-4" />, onClick: () => void handleCreateLeadStage() },
                {
                  label: 'Robotlar',
                  icon: <Bot className="h-4 w-4" />,
                  onClick: () => {
                    setAutomationStageId(columns[0]?.id ?? null)
                    setIsAutomationOpen(true)
                  },
                },
                { label: 'Eksport qilish', icon: <Download className="h-4 w-4" />, onClick: handleExportLeads },
              ]}
            />
            <Button
              size="sm"
              onClick={() => {
                setCreateInitialStageId(null)
                setIsCreateModalOpen(true)
              }}
              className="h-8 rounded-xl bg-orange-500 px-3 text-sm font-semibold text-neutral-950 shadow-none hover:bg-orange-400"
            >
              <Plus size={16} className="mr-2" />
              Yangi lid
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="min-h-0 flex-1 overflow-hidden p-0">
        <DndContext
          key={dndKey}
          sensors={sensors}
          collisionDetection={closestCorners}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragEnd={handleDragEnd}
          onDragCancel={handleDragCancel}
        >
          <div className="flex h-full overflow-hidden bg-neutral-50/20 dark:bg-neutral-950/20">
            <div className="flex-1 overflow-x-auto overflow-y-hidden">
              <SortableContext
                items={filteredColumns.map((column) => workflowColumnSortableId(column.id))}
                strategy={horizontalListSortingStrategy}
              >
                <div className="flex min-h-full min-w-max gap-4 p-5 pt-0">
                {filteredColumns.map((col) => (
                  <SortableWorkflowKanbanColumn key={col.id} id={col.id}>
                    {(dragHandleProps) => (
                    <WorkflowKanbanColumnShell
                    accentColor={col.color}
                    className="h-[calc(100vh-14rem)] min-h-128"
                    collapsed={collapsedStageIds.has(col.id)}
                    count={col.leads.length}
                    dragHandleProps={dragHandleProps}
                    emptyLabel="Bu bosqichda hozircha lid yo'q."
                    onAdd={() => {
                      setCreateInitialStageId(col.id)
                      setIsCreateModalOpen(true)
                    }}
                    onCollapse={() => toggleCollapsedStage(col.id)}
                    title={col.title}
                    tone={resolveKanbanTone(col.color)}
                    menuItems={[
                      {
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
                      },
                      ...(col.isCustom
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
                              }),
                          }]
                        : []),
                    ]}
                  >
                  <DroppableColumnBody column={col}>
                    <SortableContext items={col.leads.map((l) => l.id)} strategy={verticalListSortingStrategy}>
                        <div className="flex flex-col gap-3">
                        {col.leads.map((lead) => (
                          <div key={lead.id} onClick={() => setSelectedLeadId(lead.id)}>
                            <SortableLeadItem lead={lead} />
                          </div>
                        ))}
                      </div>
                    </SortableContext>
                  </DroppableColumnBody>
                </WorkflowKanbanColumnShell>
                    )}
                  </SortableWorkflowKanbanColumn>
                ))}
                </div>
              </SortableContext>
            </div>
          </div>
          <DragOverlay
            dropAnimation={
              defaultDropAnimationSideEffects({ styles: { active: { opacity: '0.3' } } }) as DropAnimation
            }
          >
            {activeLead ? <LeadCard lead={activeLead} /> : null}
          </DragOverlay>
        </DndContext>
      </CardContent>

      {selectedLeadId && (
        <LeadDetailModal
          leadId={selectedLeadId}
          pipelineId={activePipelineId}
          onClose={handleCloseDetail}
          onUpdated={() => void fetchBoard(activePipelineId)}
        />
      )}
      {isCreateModalOpen && (
        <CreateLeadModal
          pipelineId={activePipelineId}
          initialStageId={createInitialStageId}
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
        />
      )}
      <WorkflowBoardEditDialog
        open={isStageDialogOpen}
        initialTitle={editingStageName}
        initialColor={editingStageColor}
        initialOrder={editingStage?.order ?? (editingStage ? columns.findIndex((column) => column.id === editingStage.id) : columns.length)}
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
