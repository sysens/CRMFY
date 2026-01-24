'use client'

import { useState, useCallback, useEffect, useMemo } from 'react'
import { useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import type { Deal, DealColumn } from '../types'
import type { DragStartEvent, DragOverEvent, DragEndEvent } from '@dnd-kit/core'

interface Pipeline {
  id: string
  name: string
  stages: { id: string; name: string; color: string; order: number; stageType: string }[]
}

interface KanbanColumn {
  id: string
  name: string
  color: string
  stageType: string
  deals: KanbanDeal[]
}

interface KanbanDeal {
  id: string
  title: string
  valueCents: number
  currency: string
  createdAt: string
  tags?: string[]
  _count?: { tasks: number }
}

interface UseDealsKanbanOptions {
  onBoardUpdate?: () => void
}

interface UseDealsKanbanReturn {
  columns: DealColumn[]
  setColumns: React.Dispatch<React.SetStateAction<DealColumn[]>>
  pipelines: Pipeline[]
  activePipelineId: string | null
  setActivePipelineId: (id: string) => void
  isLoading: boolean
  showClosedDeals: boolean
  setShowClosedDeals: (show: boolean) => void
  fetchBoard: () => Promise<void>
  dealsById: Map<string, Deal>
  filteredColumns: DealColumn[]
  searchQuery: string
  setSearchQuery: (q: string) => void
  totalDealsCount: number
  overdueCount: number
  totalValue: number
}

const calcColumnTotal = (col: DealColumn) => col.deals.reduce((sum, d) => sum + (d.value || 0), 0)

export function useDealsKanban(options: UseDealsKanbanOptions = {}): UseDealsKanbanReturn {
  const [columns, setColumns] = useState<DealColumn[]>([])
  const [pipelines, setPipelines] = useState<Pipeline[]>([])
  const [activePipelineId, setActivePipelineId] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [showClosedDeals, setShowClosedDeals] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')

  const searchParams = useSearchParams()
  const urlPipelineId = searchParams.get('pipelineId')
  const urlBranchId = searchParams.get('branchId')
  const urlOwnerId = searchParams.get('ownerId')
  const urlLeadSourceId = searchParams.get('leadSourceId')
  const urlStageId = searchParams.get('stageId')
  const urlStartDate = searchParams.get('startDate')
  const urlEndDate = searchParams.get('endDate')
  const urlShowClosed = searchParams.get('showClosed') === 'true'

  useEffect(() => {
    if (urlShowClosed) {
      setShowClosedDeals(true)
    }
  }, [urlShowClosed])

  useEffect(() => {
    async function init() {
      try {
        const pRes = await fetch('/api/pipelines')
        if (!pRes.ok) throw new Error('Failed to fetch pipelines')
        const contentType = pRes.headers.get('content-type')
        if (!contentType || !contentType.includes('application/json')) {
          throw new Error('Received non-JSON response from /api/pipelines')
        }
        const pData = await pRes.json()
        if (pData.pipelines && pData.pipelines.length > 0) {
          setPipelines(pData.pipelines)
          const initialPipelineId = urlPipelineId || pData.pipelines[0].id
          setActivePipelineId(initialPipelineId)
        } else {
          setIsLoading(false)
        }
      } catch (err) {
        console.error('Failed to init board:', err)
        setIsLoading(false)
      }
    }
    init()
  }, [urlPipelineId])

  const fetchBoard = useCallback(async () => {
    if (!activePipelineId) return
    setIsLoading(true)
    try {
      const params = new URLSearchParams()
      params.append('pipelineId', activePipelineId)
      params.append('showClosed', showClosedDeals.toString())
      
      if (urlBranchId) params.append('branchId', urlBranchId)
      if (urlOwnerId) params.append('ownerId', urlOwnerId)
      if (urlLeadSourceId) params.append('leadSourceId', urlLeadSourceId)
      if (urlStageId) params.append('stageId', urlStageId)
      if (urlStartDate) params.append('startDate', urlStartDate)
      if (urlEndDate) params.append('endDate', urlEndDate)

      const res = await fetch(`/api/deals/kanban?${params.toString()}`)
      if (!res.ok) throw new Error('Failed to fetch board data')
      const contentType = res.headers.get('content-type')
      if (!contentType || !contentType.includes('application/json')) throw new Error('Non-JSON response')
      const data = await res.json()
      
      if (data.columns) {
        const mappedColumns: DealColumn[] = data.columns.map((col: KanbanColumn) => ({
          id: col.id,
          title: col.name,
          color: col.color,
          stageType: col.stageType,
          borderClass: 'border-t-border',
          deals: (col.deals || []).map((d: KanbanDeal) => ({
            id: d.id,
            dealId: d.title,
            title: d.title,
            value: d.valueCents,
            currency: d.currency,
            date: new Date(d.createdAt).toLocaleDateString(),
            tags: (d.tags || []).map((t: string) => ({ label: t, color: 'bg-muted text-muted-foreground' })),
            overdueTaskCount: d._count?.tasks || 0,
            status: { label: col.name, color: col.color || 'hsl(var(--muted-foreground))' }
          }))
        }))
        setColumns(mappedColumns)
      }
      options.onBoardUpdate?.()
    } catch (err) {
      console.error('Failed to fetch board data:', err)
    } finally {
      setIsLoading(false)
    }
  }, [activePipelineId, showClosedDeals, urlBranchId, urlOwnerId, urlLeadSourceId, urlStageId, urlStartDate, urlEndDate])

  useEffect(() => {
    if (activePipelineId) {
      fetchBoard()
    }
  }, [activePipelineId, showClosedDeals, urlBranchId, urlOwnerId, urlLeadSourceId, urlStageId, urlStartDate, urlEndDate])

  const dealsById = useMemo(() => {
    const map = new Map<string, Deal>()
    for (const col of columns) for (const d of col.deals) map.set(d.id, d)
    return map
  }, [columns])

  const filteredColumns = useMemo(() => {
    if (!searchQuery) return columns
    const q = searchQuery.toLowerCase()
    return columns.map(col => ({
      ...col,
      deals: col.deals.filter(d => 
        d.title.toLowerCase().includes(q) || 
        d.dealId?.toLowerCase().includes(q)
      )
    }))
  }, [columns, searchQuery])

  const totalDealsCount = useMemo(() => filteredColumns.reduce((sum, col) => sum + col.deals.length, 0), [filteredColumns])
  const overdueCount = useMemo(() => filteredColumns.reduce((sum, col) => sum + col.deals.filter(d => (d.overdueTaskCount || 0) > 0).length, 0), [filteredColumns])
  const totalValue = useMemo(() => filteredColumns.reduce((sum, col) => sum + calcColumnTotal(col), 0), [filteredColumns])

  return {
    columns,
    setColumns,
    pipelines,
    activePipelineId,
    setActivePipelineId,
    isLoading,
    showClosedDeals,
    setShowClosedDeals,
    fetchBoard,
    dealsById,
    filteredColumns,
    searchQuery,
    setSearchQuery,
    totalDealsCount,
    overdueCount,
    totalValue,
  }
}

interface UseBulkActionsReturn {
  selectedDeals: Set<string>
  toggleDealSelection: (id: string, selected: boolean) => void
  clearSelection: () => void
  handleBulkAction: (action: 'delete' | 'move', targetStageId?: string) => Promise<void>
  isBulkMoving: boolean
  isBulkDeleting: boolean
}

export function useBulkActions(onSuccess: () => Promise<void>): UseBulkActionsReturn {
  const [selectedDeals, setSelectedDeals] = useState<Set<string>>(new Set())
  const [isBulkMoving, setIsBulkMoving] = useState(false)
  const [isBulkDeleting, setIsBulkDeleting] = useState(false)

  const toggleDealSelection = useCallback((id: string, selected: boolean) => {
    setSelectedDeals(prev => {
      const next = new Set(prev)
      if (selected) next.add(id)
      else next.delete(id)
      return next
    })
  }, [])

  const clearSelection = useCallback(() => {
    setSelectedDeals(new Set())
  }, [])

  const handleBulkAction = useCallback(async (action: 'delete' | 'move', targetStageId?: string) => {
    if (selectedDeals.size === 0) return
    
    if (action === 'delete' && !window.confirm(`${selectedDeals.size} ta bitimni o'chirishni xohlaysizmi?`)) {
      return
    }

    if (action === 'delete') {
      setIsBulkDeleting(true)
    } else {
      setIsBulkMoving(true)
    }
    
    try {
      const res = await fetch('/api/deals/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ids: Array.from(selectedDeals),
          action,
          stageId: targetStageId
        })
      })

      if (res.ok) {
        toast.success(action === 'delete' ? `${selectedDeals.size} ta bitim o'chirildi` : `${selectedDeals.size} ta bitim ko'chirildi`)
        setSelectedDeals(new Set())
        await onSuccess()
      } else {
        const err = await res.json()
        toast.error(err.error || 'Amalni bajarishda xatolik yuz berdi')
      }
    } catch (err) {
      console.error('Bulk action error:', err)
      toast.error('Tarmoq xatosi')
    } finally {
      setIsBulkMoving(false)
      setIsBulkDeleting(false)
    }
  }, [selectedDeals, onSuccess])

  return {
    selectedDeals,
    toggleDealSelection,
    clearSelection,
    handleBulkAction,
    isBulkMoving,
    isBulkDeleting,
  }
}

interface UseStageManagementReturn {
  editingStageId: string | null
  stageNameInput: string
  stageTypeInput: 'normal' | 'won' | 'lost'
  isAddingStage: boolean
  isStageModalOpen: boolean
  newStageName: string
  newStageType: 'normal' | 'won' | 'lost'
  setEditingStageId: (id: string | null) => void
  setStageNameInput: (name: string) => void
  setStageTypeInput: (type: 'normal' | 'won' | 'lost') => void
  setIsStageModalOpen: (open: boolean) => void
  setNewStageName: (name: string) => void
  setNewStageType: (type: 'normal' | 'won' | 'lost') => void
  handleAddStage: (pipelineId: string) => Promise<void>
  handleRenameStage: (stageId: string) => Promise<void>
  handleDeleteStage: (stageId: string, stageName: string) => Promise<void>
}

export function useStageManagement(onSuccess: () => Promise<void>): UseStageManagementReturn {
  const [editingStageId, setEditingStageId] = useState<string | null>(null)
  const [stageNameInput, setStageNameInput] = useState('')
  const [stageTypeInput, setStageTypeInput] = useState<'normal' | 'won' | 'lost'>('normal')
  const [isAddingStage, setIsAddingStage] = useState(false)
  const [isStageModalOpen, setIsStageModalOpen] = useState(false)
  const [newStageName, setNewStageName] = useState('')
  const [newStageType, setNewStageType] = useState<'normal' | 'won' | 'lost'>('normal')

  const handleAddStage = useCallback(async (pipelineId: string) => {
    if (!pipelineId || !newStageName.trim()) return
    
    setIsAddingStage(true)
    try {
      const res = await fetch(`/api/pipelines/${pipelineId}/stages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          name: newStageName.trim(), 
          color: '#475569',
          stageType: newStageType
        })
      })
      if (res.ok) {
        setNewStageName('')
        setNewStageType('normal')
        setIsStageModalOpen(false)
        await onSuccess()
      } else {
        let errorMsg = "Bosqich qo'shishda xatolik"
        try {
          const contentType = res.headers.get('content-type')
          if (contentType && contentType.includes('application/json')) {
            const errData = await res.json()
            errorMsg = errData.error || errorMsg
          }
        } catch (e) {
          console.error('Error parsing error response:', e)
        }
        alert(errorMsg)
      }
    } catch (err) {
      console.error('Failed to add stage:', err)
    } finally {
      setIsAddingStage(false)
    }
  }, [newStageName, newStageType, onSuccess])

  const handleRenameStage = useCallback(async (stageId: string) => {
    if (!stageNameInput.trim()) {
      setEditingStageId(null)
      return
    }
    try {
      const res = await fetch(`/api/stages/${stageId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          name: stageNameInput.trim(),
          stageType: stageTypeInput
        })
      })
      if (res.ok) {
        setEditingStageId(null)
        await onSuccess()
      }
    } catch (err) {
      console.error('Failed to rename stage:', err)
    }
  }, [stageNameInput, stageTypeInput, onSuccess])

  const handleDeleteStage = useCallback(async (stageId: string, stageName: string) => {
    if (!window.confirm(`"${stageName}" bosqichini o'chirishni xohlaysizmi? Agar unda bitimlar bo'lsa, o'chirib bo'lmaydi.`)) {
      return
    }
    try {
      const res = await fetch(`/api/stages/${stageId}`, {
        method: 'DELETE'
      })
      if (res.ok) {
        await onSuccess()
      } else {
        const data = await res.json()
        alert(data.error || 'Bosqichni o\'chirishda xatolik')
      }
    } catch (err) {
      console.error('Failed to delete stage:', err)
    }
  }, [onSuccess])

  return {
    editingStageId,
    stageNameInput,
    stageTypeInput,
    isAddingStage,
    isStageModalOpen,
    newStageName,
    newStageType,
    setEditingStageId,
    setStageNameInput,
    setStageTypeInput,
    setIsStageModalOpen,
    setNewStageName,
    setNewStageType,
    handleAddStage,
    handleRenameStage,
    handleDeleteStage,
  }
}

interface UseDealDragDropReturn {
  activeDeal: Deal | null
  dragSourceColumnId: string | null
  handleDragStart: (event: DragStartEvent) => void
  handleDragOver: (event: DragOverEvent) => void
  handleDragEnd: (event: DragEndEvent) => Promise<void>
}

export function useDealDragDrop(
  columns: DealColumn[],
  setColumns: React.Dispatch<React.SetStateAction<DealColumn[]>>,
  dealsById: Map<string, Deal>,
  fetchBoard: () => Promise<void>
): UseDealDragDropReturn {
  const [activeDeal, setActiveDeal] = useState<Deal | null>(null)
  const [dragSourceColumnId, setDragSourceColumnId] = useState<string | null>(null)

  const findColumnId = useCallback((id: string) => {
    return (
      columns.find((col) => col.deals.some((deal) => deal.id === id))?.id ||
      columns.find((col) => col.id === id)?.id
    )
  }, [columns])

  const handleDragStart = useCallback((event: DragStartEvent) => {
    const deal = dealsById.get(String(event.active.id))
    if (deal) {
      setActiveDeal(deal)
      const sourceColumnId = findColumnId(String(event.active.id))
      setDragSourceColumnId(sourceColumnId || null)
    }
  }, [dealsById, findColumnId])

  const handleDragOver = useCallback((event: DragOverEvent) => {
    const { active, over } = event
    if (!over) return

    const activeId = String(active.id)
    const overId = String(over.id)

    const activeColumnId = findColumnId(activeId)
    const overColumnId = findColumnId(overId)

    if (!activeColumnId || !overColumnId || activeColumnId === overColumnId) return

    setColumns((prev) => {
      const activeItems = prev.find((col) => col.id === activeColumnId)?.deals || []
      const overItems = prev.find((col) => col.id === overColumnId)?.deals || []
      const activeIndex = activeItems.findIndex((i) => i.id === activeId)
      const overIndex = overItems.findIndex((i) => i.id === overId)

      let newIndex
      if (overItems.length === 0) {
        newIndex = 0
      } else {
        const isBelowOverItem =
          active.rect.current.translated && active.rect.current.translated.top > over.rect.top + over.rect.height
        const modifier = isBelowOverItem ? 1 : 0
        newIndex = overIndex >= 0 ? overIndex + modifier : overItems.length + 1
      }

      return prev.map((col) => {
        if (col.id === activeColumnId) {
          return {
            ...col,
            deals: col.deals.filter((item) => item.id !== activeId),
          }
        }
        if (col.id === overColumnId) {
          const moved = activeItems[activeIndex]
          if (!moved) return col
          const newDeals = [...col.deals.slice(0, newIndex), moved, ...col.deals.slice(newIndex)]
          return {
            ...col,
            deals: newDeals,
          }
        }
        return col
      })
    })
  }, [findColumnId, setColumns])

  const handleDragEnd = useCallback(async (event: DragEndEvent) => {
    const { active, over } = event
    const activeId = String(active.id)
    const overId = over ? String(over.id) : null

    const overColumnId = overId ? findColumnId(overId) : null
    const sourceColumnId = dragSourceColumnId

    if (sourceColumnId && overColumnId && sourceColumnId !== overColumnId) {
      try {
        const res = await fetch(`/api/deals/${activeId}/move-stage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ stageId: overColumnId })
        })
        if (!res.ok) {
          console.error('Failed to move stage on server')
          await fetchBoard()
        }
      } catch (err) {
        console.error('Failed to move stage on server:', err)
        await fetchBoard()
      }
    }

    setActiveDeal(null)
    setDragSourceColumnId(null)
  }, [dragSourceColumnId, findColumnId, fetchBoard])

  return {
    activeDeal,
    dragSourceColumnId,
    handleDragStart,
    handleDragOver,
    handleDragEnd,
  }
}
