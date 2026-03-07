'use client'

import React, { useEffect, useMemo, useState, useCallback, Suspense } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { Plus, Search, Download, Loader2, MoreVertical } from 'lucide-react'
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
} from '@dnd-kit/core'
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'
import { LeadCard } from './LeadCard'
import { LeadDetailModal } from './LeadDetailModal'
import { CreateLeadModal } from './CreateLeadModal'
import { api } from '@/lib/client/api'
import { BoardLoadingSkeleton } from '@/components/deals/components/BoardLoadingSkeleton'

interface Lead {
  id: string
  title: string
  name?: string
  phone?: string
  email?: string
  status: string
  createdAt: string
  overdueTaskCount: number
  owner?: {
    id: string
    name: string | null
    email: string | null
  } | null
}

interface LeadStatus {
  id: string
  name: string
  color: string
  isCustom?: boolean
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
  leads: Lead[]
}

const DroppableColumnBody = ({ column, children }: { column: LeadColumn; children: React.ReactNode }) => {
  const { setNodeRef } = useDroppable({ id: column.id })
  return (
    <div ref={setNodeRef} className="flex-1 overflow-y-auto px-2 custom-scrollbar pb-4 min-h-[100px] bg-[#060606]">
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

const LeadsBoardInner = () => {
  const [columns, setColumns] = useState<LeadColumn[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [activeLead, setActiveLead] = useState<Lead | null>(null)
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false)
  const [isCreatingStage, setIsCreatingStage] = useState(false)
  const [editingStage, setEditingStage] = useState<LeadStatus | null>(null)
  const [editingStageName, setEditingStageName] = useState('')
  const [editingStageColor, setEditingStageColor] = useState('#0ea5e9')
  const [savingStageId, setSavingStageId] = useState<string | null>(null)
  const [deletingStageId, setDeletingStageId] = useState<string | null>(null)
  const [dragSourceColumnId, setDragSourceColumnId] = useState<string | null>(null)
  const [dndKey, setDndKey] = useState(0)

  const searchParams = useSearchParams()
  const router = useRouter()
  const urlLeadId = searchParams.get('id')

  useEffect(() => {
    if (urlLeadId) {
      setSelectedLeadId(urlLeadId)
    }
  }, [urlLeadId])

  const handleCloseDetail = () => {
    setSelectedLeadId(null)
    if (urlLeadId) {
      const params = new URLSearchParams(searchParams.toString())
      params.delete('id')
      router.replace(`/leads${params.toString() ? `?${params.toString()}` : ''}`)
    }
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const fetchBoard = useCallback(async () => {
    setIsLoading(true)
    try {
      const res = await fetch('/api/leads/kanban')
      if (!res.ok) throw new Error('Failed to fetch leads')
        const data: KanbanResponse = await res.json()
        
        const mappedColumns: LeadColumn[] = data.statuses.map((status: LeadStatus) => ({
          id: status.id,
          title: status.name,
          color: status.color,
          isCustom: Boolean(status.isCustom),
          leads: data.leads.filter((l: Lead) => l.status === status.id)
        }))
      
      setColumns(mappedColumns)
    } catch (err) {
      console.error('Failed to fetch leads:', err)
      toast.error('Lidlarni yuklashda xatolik yuz berdi')
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchBoard()
  }, [fetchBoard])

  const handleCreateLeadStage = useCallback(async () => {
    const stageName = window.prompt("Yangi lid bosqichi nomini kiriting")
    if (!stageName || !stageName.trim()) {
      return
    }

    setIsCreatingStage(true)
    try {
      await api.request('/api/leads/stages', {
        method: 'POST',
        body: JSON.stringify({ name: stageName.trim() }),
      })
      toast.success("Yangi bosqich yaratildi")
      await fetchBoard()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Bosqich yaratishda xatolik")
    } finally {
      setIsCreatingStage(false)
    }
  }, [fetchBoard])

  const openEditStage = useCallback((stage: LeadStatus) => {
    if (!stage.isCustom) return
    setEditingStage(stage)
    setEditingStageName(stage.name)
    setEditingStageColor(stage.color || '#0ea5e9')
  }, [])

  const handleSaveStage = useCallback(async () => {
    if (!editingStage) return

    setSavingStageId(editingStage.id)
    try {
      await api.request(`/api/leads/stages/${editingStage.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editingStageName.trim(),
          color: editingStageColor,
        }),
      })
      toast.success("Bosqich yangilandi")
      setEditingStage(null)
      await fetchBoard()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Bosqichni yangilab bo'lmadi")
    } finally {
      setSavingStageId(null)
    }
  }, [editingStage, editingStageColor, editingStageName, fetchBoard])

  const handleDeleteStage = useCallback(async (stage: LeadStatus) => {
    if (!stage.isCustom) return
    if (!window.confirm(`"${stage.name}" bosqichini o'chirmoqchimisiz?`)) {
      return
    }

    setDeletingStageId(stage.id)
    try {
      const response = await api.request<{ movedLeadsCount?: number }>(`/api/leads/stages/${stage.id}`, {
        method: 'DELETE',
      })
      const movedCount = response.movedLeadsCount ?? 0
      toast.success(
        movedCount > 0
          ? `Bosqich o'chirildi, ${movedCount} ta lid "Yangi" bosqichiga ko'chirildi`
          : "Bosqich o'chirildi"
      )
      await fetchBoard()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Bosqichni o'chirib bo'lmadi")
    } finally {
      setDeletingStageId(null)
    }
  }, [fetchBoard])

  const leadsById = useMemo(() => {
    const map = new Map<string, Lead>()
    for (const col of columns) for (const l of col.leads) map.set(l.id, l)
    return map
  }, [columns])

  const filteredColumns = useMemo(() => {
    if (!searchQuery) return columns
    const q = searchQuery.toLowerCase()
    return columns.map(col => ({
      ...col,
      leads: col.leads.filter(l => 
        l.title.toLowerCase().includes(q) || 
        (l.name && l.name.toLowerCase().includes(q)) ||
        (l.phone && l.phone.includes(q))
      )
    }))
  }, [columns, searchQuery])

  const findColumnId = (id: string) => {
    return (
      columns.find((col) => col.leads.some((l) => l.id === id))?.id ||
      columns.find((col) => col.id === id)?.id
    )
  }

  const handleDragStart = (event: DragStartEvent) => {
    const lead = leadsById.get(String(event.active.id))
    if (lead) {
      setActiveLead(lead)
      setDragSourceColumnId(findColumnId(String(event.active.id)) || null)
    }
  }

  const handleDragOver = (event: DragOverEvent) => {
    const { active, over } = event
    if (!over) return

    const activeId = String(active.id)
    const overId = String(over.id)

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
    const overColumnId = over ? findColumnId(String(over.id)) : null
    const sourceColumnId = dragSourceColumnId

    if (sourceColumnId && overColumnId && sourceColumnId !== overColumnId) {
      try {
        await api.request(`/api/leads/${activeId}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: overColumnId })
        })
        toast.success('Lid holati yangilandi')
        setDndKey((k) => k + 1)
      } catch (err) {
        console.error('[LeadsBoard] Lid holati o\'zgartirishda xatolik:', err)
        toast.error('Xatolik yuz berdi')
        await fetchBoard()
      }
    } else if (sourceColumnId && overColumnId && sourceColumnId === overColumnId && over) {
      const activeColIndex = columns.findIndex((col) => col.id === sourceColumnId)
      const activeItems = columns[activeColIndex]?.leads ?? []
      const activeIndex = activeItems.findIndex((i) => i.id === activeId)
      const overIndex = activeItems.findIndex((i) => i.id === String(over.id))

      if (activeIndex !== overIndex && activeIndex >= 0 && overIndex >= 0) {
        setColumns((prev) => {
          const newCols = [...prev]
          newCols[activeColIndex] = {
            ...newCols[activeColIndex],
            leads: arrayMove(activeItems, activeIndex, overIndex),
          }
          return newCols
        })
      }
    }

    setActiveLead(null)
    setDragSourceColumnId(null)
  }

  if (isLoading && columns.length === 0) {
    return <BoardLoadingSkeleton title="Lidlar" />
  }

  return (
    <div className="h-full flex flex-col bg-background overflow-hidden rounded-sm shadow-sm border border-border">
      <div className="h-14 border-b border-border flex items-center justify-between px-4 bg-background">
        <div className="flex items-center gap-4">
          <h2 className="font-bold text-foreground uppercase tracking-tight text-lg">Lidlar</h2>
          <Separator orientation="vertical" className="h-6" />
          <div className="relative group">
            <Search className="absolute left-0 top-1/2 -translate-y-1/2 text-muted-foreground group-hover:text-foreground transition-colors" size={18} />
            <input
              type="text"
              placeholder="Qidiruv"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-7 pr-4 py-1 text-sm bg-transparent border-none focus:outline-none focus:ring-0 placeholder-muted-foreground text-foreground w-64"
            />
          </div>
        </div>
        <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="text-foreground border-border hover:bg-muted"
              onClick={() => void handleCreateLeadStage()}
              disabled={isCreatingStage}
            >
              {isCreatingStage ? <Loader2 size={16} className="mr-1 animate-spin" /> : <Plus size={16} className="mr-1" />}
              Bosqich qo'shish
            </Button>
            <Button variant="outline" size="sm" className="text-foreground border-border hover:bg-muted" onClick={() => window.location.href = '/api/contacts/export'}>
              <Download size={16} className="mr-1" /> Eksport qilish
            </Button>
          <Button size="sm" className="font-bold uppercase tracking-wide bg-primary hover:bg-primary/90 text-primary-foreground" onClick={() => setIsCreateModalOpen(true)}>
            <Plus size={16} className="mr-1" /> Yangi lid
          </Button>
        </div>
      </div>

      <DndContext key={dndKey} sensors={sensors} collisionDetection={closestCorners} onDragStart={handleDragStart} onDragOver={handleDragOver} onDragEnd={handleDragEnd}>
        <div className="flex-1 flex overflow-hidden bg-muted/30">
          <div className="flex-1 overflow-x-auto">
            <div className="flex h-full min-w-max p-4 gap-4">
              {filteredColumns.map((col) => (
                <div key={col.id} className="w-[340px] flex flex-col h-full rounded-lg overflow-hidden bg-muted/50">
                  <div className="p-3 flex flex-col items-center justify-between border-b border-border bg-background/50 backdrop-blur-sm sticky top-0 z-10 border-t-4" style={{ borderTopColor: col.color }}>
                    <div className="flex w-full items-center justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-xs font-bold text-foreground uppercase tracking-wide">{col.title}</h3>
                        <div className="text-[11px] text-muted-foreground font-medium">{col.leads.length} lid</div>
                      </div>
                      {col.isCustom ? (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-7 w-7">
                              <MoreVertical className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => openEditStage({ id: col.id, name: col.title, color: col.color, isCustom: col.isCustom })}>
                              Tahrirlash
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              className="text-destructive"
                              disabled={deletingStageId === col.id}
                              onClick={() => void handleDeleteStage({ id: col.id, name: col.title, color: col.color, isCustom: col.isCustom })}
                            >
                              {deletingStageId === col.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                              O'chirish
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      ) : null}
                    </div>
                  </div>
                  <DroppableColumnBody column={col}>
                    <SortableContext items={col.leads.map((l) => l.id)} strategy={verticalListSortingStrategy}>
                      <div className="flex flex-col gap-3 p-1">
                        {col.leads.map((lead) => (
                          <div key={lead.id} onClick={() => setSelectedLeadId(lead.id)}>
                            <SortableLeadItem lead={lead} />
                          </div>
                        ))}
                      </div>
                    </SortableContext>
                  </DroppableColumnBody>
                </div>
              ))}
            </div>
          </div>
        </div>
        <DragOverlay dropAnimation={defaultDropAnimationSideEffects({ styles: { active: { opacity: '0.3' } } }) as DropAnimation}>
          {activeLead ? <LeadCard lead={activeLead} /> : null}
        </DragOverlay>
      </DndContext>

      {selectedLeadId && <LeadDetailModal leadId={selectedLeadId} onClose={handleCloseDetail} onUpdated={fetchBoard} />}
      {isCreateModalOpen && <CreateLeadModal onClose={() => setIsCreateModalOpen(false)} onCreated={fetchBoard} />}
      <Dialog open={Boolean(editingStage)} onOpenChange={(open) => !open && setEditingStage(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Lid bosqichini tahrirlash</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="lead-stage-name">Bosqich nomi</Label>
              <Input
                id="lead-stage-name"
                value={editingStageName}
                onChange={(event) => setEditingStageName(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="lead-stage-color">Rang</Label>
              <div className="flex items-center gap-2">
                <input
                  id="lead-stage-color"
                  type="color"
                  value={editingStageColor}
                  onChange={(event) => setEditingStageColor(event.target.value)}
                  className="h-10 w-14 rounded border border-border bg-background cursor-pointer"
                />
                <Input
                  value={editingStageColor}
                  onChange={(event) => setEditingStageColor(event.target.value)}
                  className="font-mono w-28"
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingStage(null)}>
              Bekor
            </Button>
            <Button onClick={() => void handleSaveStage()} disabled={savingStageId === editingStage?.id}>
              {savingStageId === editingStage?.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Saqlash
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export const LeadsBoard = () => {
  const [isMounted, setIsMounted] = useState(false)
  useEffect(() => { setIsMounted(true) }, [])
  if (!isMounted) return <BoardLoadingSkeleton title="Lidlar" />
  return (
    <Suspense fallback={<BoardLoadingSkeleton title="Lidlar" showSpinner />}>
      <LeadsBoardInner />
    </Suspense>
  )
}
