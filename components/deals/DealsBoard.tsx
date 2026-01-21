'use client'

import React, { useEffect, useState, Suspense } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Plus, Search, Loader2, Download } from 'lucide-react'
import {
  DndContext,
  DragOverlay,
  closestCorners,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  defaultDropAnimationSideEffects,
  type DropAnimation,
} from '@dnd-kit/core'
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'

import { DealCard } from './DealCard'
import { DealDetailModal } from './DealDetailModal'
import { CreateDealModal } from './CreateDealModal'
import { UnsortedLeads } from './UnsortedLeads'
import { StageAutomationModal } from './StageAutomationModal'
import { TopStatsBar } from './TopStatsBar'
import { KanbanColumn, AddStageButton } from './KanbanColumn'
import { BulkActionsBar } from './BulkActionsBar'
import { 
  useDealsKanban, 
  useBulkActions, 
  useStageManagement, 
  useDealDragDrop 
} from './hooks/useDealsBoard'

function DealsBoardInner() {
  const kanban = useDealsKanban()
  const bulkActions = useBulkActions(kanban.fetchBoard)
  const stageManagement = useStageManagement(kanban.fetchBoard)
  const dragDrop = useDealDragDrop(
    kanban.columns,
    kanban.setColumns,
    kanban.dealsById,
    kanban.fetchBoard
  )

  const [selectedDealId, setSelectedDealId] = useState<string | null>(null)
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false)
  const [userRole, setUserRole] = useState<string | null>(null)
  const [isUnsortedPanelOpen, setIsUnsortedPanelOpen] = useState(false)
  const [automationStage, setAutomationStage] = useState<{ id: string; name: string } | null>(null)

  const searchParams = useSearchParams()
  const router = useRouter()
  const urlDealId = searchParams.get('id')

  useEffect(() => {
    if (urlDealId) {
      setSelectedDealId(urlDealId)
    }
  }, [urlDealId])

  const handleCloseDetail = () => {
    setSelectedDealId(null)
    if (urlDealId) {
      const params = new URLSearchParams(searchParams.toString())
      params.delete('id')
      router.replace(`/deals${params.toString() ? `?${params.toString()}` : ''}`)
    }
  }

  useEffect(() => {
    async function getMe() {
      try {
        const res = await fetch('/api/me')
        if (res.ok) {
          const data = await res.json()
          setUserRole(data.membership.role)
        }
      } catch (err) {
        console.error('Failed to fetch user info:', err)
      }
    }
    getMe()
  }, [])

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 8 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  )

  const dropAnimation: DropAnimation = {
    sideEffects: defaultDropAnimationSideEffects({
      styles: { active: { opacity: '0.3' } },
    }),
  }

  if (kanban.isLoading && kanban.columns.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center bg-background dark:bg-card h-full">
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col bg-background overflow-hidden rounded-sm shadow-sm border border-border">
      <div className="h-14 border-b border-border flex items-center justify-between px-4 bg-card">
        <div className="flex items-center gap-4">
          <h2 className="font-bold text-foreground uppercase tracking-tight text-lg whitespace-nowrap">
            {kanban.pipelines.find(p => p.id === kanban.activePipelineId)?.name || 'Voronka'}
          </h2>
          <Separator orientation="vertical" className="h-6" />
          <div className="relative flex items-center max-w-sm w-full">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={16} />
            <Input
              type="text"
              placeholder="Qidiruv..."
              value={kanban.searchQuery}
              onChange={(e) => kanban.setSearchQuery(e.target.value)}
              className="pl-9 h-9 bg-muted/50 border-border focus-visible:ring-primary text-xs"
            />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className={cn(
              "text-xs font-bold transition-all",
              kanban.showClosedDeals 
                ? "bg-primary text-primary-foreground border-primary" 
                : "text-muted-foreground"
            )}
            onClick={() => kanban.setShowClosedDeals(!kanban.showClosedDeals)}
          >
            {kanban.showClosedDeals ? "Berkitish" : "Ko'rsatish"}
          </Button>
          <Button 
            variant="outline" 
            size="sm" 
            className={cn(
              "text-primary border-primary/20 hover:bg-primary/10 relative font-bold transition-all",
              isUnsortedPanelOpen && "bg-primary/10 border-primary"
            )}
            onClick={() => setIsUnsortedPanelOpen(!isUnsortedPanelOpen)}
          >
            Kelgan bitimlar
          </Button>
          {kanban.pipelines.length > 1 && (
            <Select value={kanban.activePipelineId || ''} onValueChange={(val) => kanban.setActivePipelineId(val)}>
              <SelectTrigger className="h-8 w-[180px] text-xs border-border bg-card">
                <SelectValue placeholder="Voronkani tanlang" />
              </SelectTrigger>
              <SelectContent className="bg-card border-border">
                {kanban.pipelines.map(p => (
                  <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <Button
            variant="outline"
            size="sm"
            className="text-muted-foreground border-border hover:bg-muted"
            onClick={() => { window.location.href = '/api/deals/export' }}
          >
            <Download size={16} className="mr-1" /> Eksport qilish
          </Button>
          <Button 
            size="sm" 
            className="font-bold uppercase tracking-wide bg-primary hover:bg-primary/90 text-primary-foreground" 
            onClick={() => {
              if (!kanban.activePipelineId) {
                alert('Voronka mavjud emas. Iltimos, yuklanishini kuting yoki sozlamalardan yarating.')
                return
              }
              setIsCreateModalOpen(true)
            }}
          >
            <Plus size={16} className="mr-1" /> Yangi bitim
          </Button>
        </div>
      </div>

      <TopStatsBar 
        dealsCount={kanban.totalDealsCount} 
        overdueCount={kanban.overdueCount} 
        totalValue={kanban.totalValue} 
      />

      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={dragDrop.handleDragStart}
        onDragOver={dragDrop.handleDragOver}
        onDragEnd={dragDrop.handleDragEnd}
      >
        <div className="flex-1 flex overflow-hidden bg-muted/5 relative">
          <div className="flex-1 overflow-x-auto">
            <div className="flex h-full min-w-max p-4 gap-4">
              {kanban.filteredColumns.map((col) => (
                <KanbanColumn
                  key={col.id}
                  column={col}
                  selectedDeals={bulkActions.selectedDeals}
                  onSelectDeal={bulkActions.toggleDealSelection}
                  onDealClick={setSelectedDealId}
                  userRole={userRole}
                  editingStageId={stageManagement.editingStageId}
                  stageNameInput={stageManagement.stageNameInput}
                  stageTypeInput={stageManagement.stageTypeInput}
                  onEditStage={(id, name, type) => {
                    stageManagement.setEditingStageId(id)
                    stageManagement.setStageNameInput(name)
                    stageManagement.setStageTypeInput(type)
                  }}
                  onStageNameChange={stageManagement.setStageNameInput}
                  onStageTypeChange={stageManagement.setStageTypeInput}
                  onSaveStage={stageManagement.handleRenameStage}
                  onCancelEdit={() => stageManagement.setEditingStageId(null)}
                  onDeleteStage={stageManagement.handleDeleteStage}
                  onAutomation={(id, name) => setAutomationStage({ id, name })}
                />
              ))}

              <AddStageButton 
                isAddingStage={stageManagement.isAddingStage}
                userRole={userRole}
                onClick={() => userRole === 'admin' && stageManagement.setIsStageModalOpen(true)}
              />
            </div>
          </div>

          {isUnsortedPanelOpen && (
            <div 
              className="fixed inset-0 z-40 bg-black/5 backdrop-blur-[1px] animate-in fade-in duration-300"
              onClick={() => setIsUnsortedPanelOpen(false)}
            />
          )}

          <div 
            className={cn(
              "z-50 border-l border-border bg-card overflow-y-auto transition-all duration-300 ease-in-out shadow-2xl",
              isUnsortedPanelOpen ? "w-[360px] opacity-100" : "w-0 opacity-0 overflow-hidden border-none"
            )}
          >
            <div className="min-w-[360px] h-full">
              <UnsortedLeads onAccepted={kanban.fetchBoard} />
            </div>
          </div>
        </div>

        <BulkActionsBar
          selectedCount={bulkActions.selectedDeals.size}
          columns={kanban.columns}
          onMove={(stageId) => bulkActions.handleBulkAction('move', stageId)}
          onDelete={() => bulkActions.handleBulkAction('delete')}
          onCancel={bulkActions.clearSelection}
          isBulkMoving={bulkActions.isBulkMoving}
          isBulkDeleting={bulkActions.isBulkDeleting}
        />

        <DragOverlay dropAnimation={dropAnimation}>
          {dragDrop.activeDeal ? <DealCard deal={dragDrop.activeDeal} /> : null}
        </DragOverlay>
      </DndContext>

      {selectedDealId && (
        <DealDetailModal dealId={selectedDealId} onClose={handleCloseDetail} />
      )}

      {isCreateModalOpen && kanban.activePipelineId && (
        <CreateDealModal
          pipelineId={kanban.activePipelineId}
          stages={kanban.columns}
          onClose={() => setIsCreateModalOpen(false)}
          onCreated={kanban.fetchBoard}
        />
      )}

      <Dialog open={stageManagement.isStageModalOpen} onOpenChange={stageManagement.setIsStageModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Yangi bosqich qo'shish</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <label className="text-sm font-medium">Bosqich nomi</label>
              <Input
                autoFocus
                placeholder="Masalan: Shartnoma kutilyapti..."
                value={stageManagement.newStageName}
                onChange={(e) => stageManagement.setNewStageName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && kanban.activePipelineId) {
                    stageManagement.handleAddStage(kanban.activePipelineId)
                  }
                }}
              />
              <p className="text-[10px] text-muted-foreground">
                Bosqich nomini xohlagancha qo'yishingiz mumkin.
              </p>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Bosqich kategoriyasi</label>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant={stageManagement.newStageType === 'normal' ? 'default' : 'outline'}
                  size="sm"
                  className="flex-1 text-xs"
                  onClick={() => stageManagement.setNewStageType('normal')}
                >
                  Faol
                </Button>
                <Button
                  type="button"
                  variant={stageManagement.newStageType === 'won' ? 'default' : 'outline'}
                  size="sm"
                  className="flex-1 text-xs"
                  onClick={() => stageManagement.setNewStageType('won')}
                >
                  Muvaffaqiyatli
                </Button>
                <Button
                  type="button"
                  variant={stageManagement.newStageType === 'lost' ? 'default' : 'outline'}
                  size="sm"
                  className="flex-1 text-xs"
                  onClick={() => stageManagement.setNewStageType('lost')}
                >
                  Muvaffaqiyatsiz
                </Button>
              </div>
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <Button variant="ghost" onClick={() => stageManagement.setIsStageModalOpen(false)}>
                Bekor qilish
              </Button>
              <Button 
                onClick={() => kanban.activePipelineId && stageManagement.handleAddStage(kanban.activePipelineId)} 
                disabled={stageManagement.isAddingStage || !stageManagement.newStageName.trim()}
              >
                {stageManagement.isAddingStage && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
                Bosqichni yaratish
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {automationStage && (
        <StageAutomationModal 
          stageId={automationStage.id} 
          stageName={automationStage.name} 
          isOpen={!!automationStage} 
          onClose={() => setAutomationStage(null)} 
        />
      )}
    </div>
  )
}

export function DealsBoard() {
  const [isMounted, setIsMounted] = useState(false)

  useEffect(() => {
    setIsMounted(true)
  }, [])

  if (!isMounted) {
    return (
      <div className="h-full flex flex-col bg-background overflow-hidden rounded-xl shadow-sm border border-border">
        <div className="h-14 border-b border-border flex items-center justify-between px-4 bg-card">
          <div className="flex items-center gap-4">
            <h2 className="font-bold text-foreground uppercase tracking-tight text-lg">Yuklanmoqda...</h2>
          </div>
        </div>
        <div className="flex-1 flex items-center justify-center">
          <div className="animate-pulse text-muted-foreground">Yuklanmoqda...</div>
        </div>
      </div>
    )
  }

  return (
    <Suspense fallback={
      <div className="h-full flex flex-col bg-background overflow-hidden rounded-xl shadow-sm border border-border">
        <div className="h-14 border-b border-border flex items-center justify-between px-4 bg-card">
          <h2 className="font-bold text-foreground uppercase tracking-tight text-lg">Yuklanmoqda...</h2>
        </div>
        <div className="flex-1 flex items-center justify-center">
          <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
        </div>
      </div>
    }>
      <DealsBoardInner />
    </Suspense>
  )
}
