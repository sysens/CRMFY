'use client'

import React, { useEffect, useMemo, useState, useCallback, Suspense, useRef } from 'react'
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
  type DragCancelEvent,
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
import { Badge } from '@/components/ui/badge'
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useConfirmDialog } from '@/components/ui/confirm-dialog'
import { toast } from 'sonner'
import { LeadCard } from './LeadCard'
import { LeadDetailModal } from './LeadDetailModal'
import { CreateLeadModal } from './CreateLeadModal'
import { api } from '@/lib/client/api'
import { BoardLoadingSkeleton } from '@/components/deals/components/BoardLoadingSkeleton'
import { escapeCsvCell } from '@/lib/shared/csv'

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

interface LeadBoardOrderUpdate {
  id: string
  boardOrder: number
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
      className="min-h-[120px] flex-1 overflow-y-auto bg-transparent px-3 pb-4 pt-3 custom-scrollbar"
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

const LeadsBoardInner = () => {
  const { confirmAsync } = useConfirmDialog()
  const [columns, setColumns] = useState<LeadColumn[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [activeLead, setActiveLead] = useState<Lead | null>(null)
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false)
  const [isStageDialogOpen, setIsStageDialogOpen] = useState(false)
  const [editingStage, setEditingStage] = useState<LeadStatus | null>(null)
  const [editingStageName, setEditingStageName] = useState('')
  const [editingStageColor, setEditingStageColor] = useState('#0ea5e9')
  const [savingStageId, setSavingStageId] = useState<string | null>(null)
  const [deletingStageId, setDeletingStageId] = useState<string | null>(null)
  const [dragSourceColumnId, setDragSourceColumnId] = useState<string | null>(null)
  const [dndKey, setDndKey] = useState(0)
  const dragColumnsSnapshotRef = useRef<LeadColumn[] | null>(null)
  const columnsRef = useRef<LeadColumn[]>([])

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

  useEffect(() => {
    columnsRef.current = columns
  }, [columns])

  const handleCreateLeadStage = useCallback(async () => {
    setEditingStage(null)
    setEditingStageName('')
    setEditingStageColor('#0ea5e9')
    setIsStageDialogOpen(true)
  }, [])

  const openEditStage = useCallback((stage: LeadStatus) => {
    setEditingStage(stage)
    setEditingStageName(stage.name)
    setEditingStageColor(stage.color || '#0ea5e9')
    setIsStageDialogOpen(true)
  }, [])

  const handleSaveStage = useCallback(async () => {
    if (!editingStageName.trim()) {
      toast.error("Bosqich nomini kiriting")
      return
    }

    const currentStageId = editingStage?.id ?? 'new'
    setSavingStageId(currentStageId)
    try {
      if (editingStage) {
        await api.request(`/api/leads/stages/${editingStage.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: editingStageName.trim(),
            color: editingStageColor,
          }),
        })
        toast.success("Bosqich yangilandi")
      } else {
        await api.request('/api/leads/stages', {
          method: 'POST',
          body: JSON.stringify({
            name: editingStageName.trim(),
            color: editingStageColor,
          }),
        })
        toast.success("Yangi bosqich yaratildi")
      }
      setEditingStage(null)
      setIsStageDialogOpen(false)
      await fetchBoard()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Bosqichni yangilab bo'lmadi")
    } finally {
      setSavingStageId(null)
    }
  }, [editingStage, editingStageColor, editingStageName, fetchBoard])

  const handleDeleteStage = useCallback(async (stage: LeadStatus) => {
    if (!stage.isCustom) return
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
  }, [confirmAsync, fetchBoard])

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
        (l.phone && l.phone.includes(q)) ||
        (l.email && l.email.toLowerCase().includes(q))
      )
    }))
  }, [columns, searchQuery])

  const findColumnId = (id: string) => {
    const currentColumns = columnsRef.current
    return (
      currentColumns.find((col) => col.leads.some((l) => l.id === id))?.id ||
      currentColumns.find((col) => col.id === id)?.id
    )
  }

  const handleDragStart = (event: DragStartEvent) => {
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
          body: JSON.stringify({ status: overColumnId })
        })
        toast.success('Lid holati yangilandi')
        await fetchBoard()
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
          await fetchBoard()
        } catch (err) {
          console.error('[LeadsBoard] Lid tartibini saqlashda xatolik:', err)
          await fetchBoard()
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
    <Card className="flex h-full flex-col overflow-hidden rounded-xl border-border bg-card shadow-sm">
      <CardHeader className="gap-3 border-b border-border/70 px-4 !py-0">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <CardTitle className="text-base">Lidlar</CardTitle>
            <Badge variant="secondary" className="h-6 rounded-md px-2 text-[11px] font-medium">
              {totalLeads} lid
            </Badge>
            <Badge variant="outline" className="h-6 rounded-md px-2 text-[11px] font-medium">
              {columns.length} bosqich
            </Badge>
          </div>

          <div className="relative w-full max-w-xs flex-1 xl:max-w-sm">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
              size={16}
            />
            <Input
              type="text"
              placeholder="Lidlar bo‘yicha qidiruv"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-8 rounded-md pl-9"
            />
          </div>

          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleCreateLeadStage()}
            >
              <Plus size={16} className="mr-2" />
              Bosqich qo&apos;shish
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleExportLeads}
            >
              <Download size={16} className="mr-2" />
              Eksport qilish
            </Button>
            <Button
              size="sm"
              onClick={() => setIsCreateModalOpen(true)}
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
          <div className="flex h-full overflow-hidden bg-muted/15">
            <div className="flex-1 overflow-x-auto overflow-y-hidden">
              <div className="flex min-h-full min-w-max gap-4 p-5 pt-0">
              {filteredColumns.map((col) => (
                  <div
                    key={col.id}
                    className="flex  h-[calc(100vh-14rem)] min-h-128  w-[348px] flex-col overflow-hidden border border-border/70 bg-card/80"
                  >
                    <div className={`px-4 py-0.5 backdrop-blur `}
                    style={{ backgroundColor: `${col.color}` }}
                    >
                    <div className="flex w-full items-center justify-between gap-2">
                      <div className="min-w-0">
                          <div className="flex ">
                            <h3 className="truncate text-sm font-semibold text-foreground">
                              {col.title}
                            </h3>
                            <span
                              className="inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10px] font-semibold text-white">
                              {col.leads.length}
                            </span>
                          </div>
                      </div>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-8 w-8 rounded-2xl">
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            <DropdownMenuItem
                              onClick={() =>
                                openEditStage({
                                  id: col.id,
                                  name: col.title,
                                  color: col.color,
                                  isCustom: col.isCustom,
                                })
                              }
                            >
                            Tahrirlash
                          </DropdownMenuItem>
                          {col.isCustom ? (
                            <DropdownMenuItem
                              className="text-destructive"
                              disabled={deletingStageId === col.id}
                              onClick={() => void handleDeleteStage({ id: col.id, name: col.title, color: col.color, isCustom: col.isCustom })}
                            >
                              {deletingStageId === col.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                              O'chirish
                            </DropdownMenuItem>
                          ) : null}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>

                  <DroppableColumnBody column={col}>
                    <SortableContext items={col.leads.map((l) => l.id)} strategy={verticalListSortingStrategy}>
                        <div className="flex flex-col gap-3">
                        {col.leads.map((lead) => (
                          <div key={lead.id} onClick={() => setSelectedLeadId(lead.id)}>
                            <SortableLeadItem lead={lead} />
                          </div>
                        ))}
                          {col.leads.length === 0 ? (
                            <div className="rounded-2xl border border-dashed border-border/70 bg-background/60 px-4 py-10 text-center text-sm text-muted-foreground">
                              Bu bosqichda hozircha lid yo&apos;q.
                            </div>
                          ) : null}
                      </div>
                    </SortableContext>
                  </DroppableColumnBody>
                </div>
              ))}
              </div>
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

      {selectedLeadId && <LeadDetailModal leadId={selectedLeadId} onClose={handleCloseDetail} onUpdated={fetchBoard} />}
      {isCreateModalOpen && <CreateLeadModal onClose={() => setIsCreateModalOpen(false)} onCreated={fetchBoard} />}
      <Dialog
        open={isStageDialogOpen}
        onOpenChange={(open) => {
          setIsStageDialogOpen(open)
          if (!open) {
            setEditingStage(null)
            setEditingStageName('')
            setEditingStageColor('#0ea5e9')
          }
        }}
      >
        <DialogContent className="max-w-xl rounded-xl border-border/80 p-0 shadow-xl">
          <DialogHeader className="border-b border-border/70 px-6 py-5">
            <DialogTitle>{editingStage ? 'Lid bosqichini tahrirlash' : 'Yangi lid bosqichi'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 px-6 py-5">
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
                  className="h-10 w-14 cursor-pointer rounded-2xl border border-border bg-background"
                />
                <Input
                  value={editingStageColor}
                  onChange={(event) => setEditingStageColor(event.target.value)}
                  className="w-28 font-mono"
                />
              </div>
            </div>
          </div>
          <DialogFooter className="border-t border-border/70 px-6 py-4">
            <Button
              variant="outline"
              className="rounded-2xl"
              onClick={() => {
                setEditingStage(null)
                setIsStageDialogOpen(false)
              }}
            >
              Bekor
            </Button>
            <Button
              className="rounded-2xl"
              onClick={() => void handleSaveStage()}
              disabled={savingStageId === (editingStage?.id ?? 'new')}
            >
              {savingStageId === (editingStage?.id ?? 'new') ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Saqlash
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}

export const LeadsBoard = () => (
  <Suspense fallback={<BoardLoadingSkeleton title="Lidlar" showSpinner />}>
    <LeadsBoardInner />
  </Suspense>
)
