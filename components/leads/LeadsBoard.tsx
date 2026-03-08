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
import { Badge } from '@/components/ui/badge'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { useConfirmDialog } from '@/components/ui/confirm-dialog'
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
    <div
      ref={setNodeRef}
      className="flex-1 overflow-y-auto px-3 pb-4 pt-3 custom-scrollbar min-h-[120px] bg-transparent"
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

  const totalLeads = columns.reduce((count, column) => count + column.leads.length, 0)
  const customStagesCount = columns.filter((column) => column.isCustom).length

  return (
    <Card className="flex h-full flex-col overflow-hidden rounded-[28px] border-border/80 bg-card/90 shadow-sm">
      <CardHeader className="gap-5 border-b border-border/70">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
          <div className="space-y-3">
            <div>
              <CardTitle className="text-xl">Lidlar</CardTitle>
              <CardDescription className="mt-1 max-w-2xl">
                Yangi arizalarni bosqichlar bo‘yicha boshqaring, tez qidiring va drag-drop bilan harakatlantiring.
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              <Badge variant="secondary" className="rounded-full px-3 py-1">
                {totalLeads} ta lid
              </Badge>
              <Badge variant="outline" className="rounded-full px-3 py-1">
                {columns.length} ta bosqich
              </Badge>
              <Badge variant="outline" className="rounded-full px-3 py-1">
                {customStagesCount} ta custom bosqich
              </Badge>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="rounded-2xl"
              onClick={() => void handleCreateLeadStage()}
            >
              <Plus size={16} className="mr-2" />
              Bosqich qo&apos;shish
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="rounded-2xl"
              onClick={() => window.location.href = '/api/contacts/export'}
            >
              <Download size={16} className="mr-2" />
              Eksport qilish
            </Button>
            <Button
              size="sm"
              className="rounded-2xl"
              onClick={() => setIsCreateModalOpen(true)}
            >
              <Plus size={16} className="mr-2" />
              Yangi lid
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full max-w-md">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
              size={18}
            />
            <Input
              type="text"
              placeholder="Lidlar bo‘yicha qidiruv"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-11 rounded-2xl pl-10"
            />
          </div>
          <p className="text-sm text-muted-foreground">
            Bosqich ichida tartiblash va ustunlar orasida ko‘chirish saqlanadi.
          </p>
        </div>
      </CardHeader>

      <CardContent className="min-h-0 flex-1 p-0">
        <DndContext
          key={dndKey}
          sensors={sensors}
          collisionDetection={closestCorners}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragEnd={handleDragEnd}
        >
          <div className="flex h-full overflow-hidden bg-muted/15">
            <ScrollArea className="flex-1">
              <div className="flex h-full min-w-max gap-4 p-5">
              {filteredColumns.map((col) => (
                  <div
                    key={col.id}
                    className="flex h-full w-[348px] flex-col overflow-hidden rounded-[24px] border border-border/70 bg-card/80 shadow-sm"
                  >
                    <div
                      className="sticky top-0 z-10 border-b border-border/70 bg-card/95 px-4 py-4 backdrop-blur"
                      style={{ boxShadow: `inset 0 3px 0 ${col.color}` }}
                    >
                    <div className="flex w-full items-center justify-between gap-2">
                      <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <div
                              className="h-2.5 w-2.5 rounded-full"
                              style={{ backgroundColor: col.color }}
                            />
                            <h3 className="truncate text-sm font-semibold text-foreground">
                              {col.title}
                            </h3>
                          </div>
                          <div className="mt-2 flex items-center gap-2">
                            <Badge variant="secondary" className="rounded-full px-2.5 py-0.5 text-[11px]">
                              {col.leads.length} lid
                            </Badge>
                            {col.isCustom ? (
                              <Badge variant="outline" className="rounded-full px-2.5 py-0.5 text-[11px]">
                                Custom
                              </Badge>
                            ) : null}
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
            </ScrollArea>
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
        <DialogContent className="max-w-xl rounded-[28px] border-border/80 p-0 shadow-2xl">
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
