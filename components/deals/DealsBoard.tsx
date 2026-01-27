'use client'

import React, { useEffect, useState, Suspense } from 'react'
import * as Sentry from '@sentry/nextjs'
import { useSearchParams, useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Loader2 } from 'lucide-react'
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
import { MESSAGE_NO_PIPELINE } from './constants'

import { DealCard } from './DealCard'
import { DealDetailModal } from './DealDetailModal'
import { CreateDealModal } from './CreateDealModal'
import { StageAutomationModal } from './StageAutomationModal'
import { TopStatsBar } from './TopStatsBar'
import { KanbanColumn, AddStageButton } from './KanbanColumn'
import { BulkActionsBar } from './BulkActionsBar'
import { BoardToolbar } from './components/BoardToolbar'
import { BoardLoadingSkeleton } from './components/BoardLoadingSkeleton'
import { UnsortedPanel } from './components/UnsortedPanel'
import { AddStageDialog, type StageType } from './components/AddStageDialog'
import { 
  useDealsKanban, 
  useBulkActions, 
  useStageManagement, 
  useDealDragDrop 
} from './hooks/useDealsBoard'
import { DealsProvider, useDealsContext } from './context/DealsContext'

function DealsBoardInner() {
  const { 
    kanban, 
    bulkActions, 
    stageManagement, 
    dragDrop, 
    userRole, 
    isUnsortedPanelOpen, 
    setIsUnsortedPanelOpen,
    selectedDealId,
    setSelectedDealId
  } = useDealsContext()

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false)
  const [automationStage, setAutomationStage] = useState<{ id: string; name: string } | null>(null)

  const searchParams = useSearchParams()
  const router = useRouter()
  const urlDealId = searchParams.get('id')

  useEffect(() => {
    if (urlDealId) {
      setSelectedDealId(urlDealId)
    }
  }, [urlDealId, setSelectedDealId])

  const handleCloseDetail = () => {
    setSelectedDealId(null)
    if (urlDealId) {
      const params = new URLSearchParams(searchParams.toString())
      params.delete('id')
      router.replace(`/deals${params.toString() ? `?${params.toString()}` : ''}`)
    }
  }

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

  const handleCreateDeal = () => {
    if (!kanban.activePipelineId) {
      toast.error(MESSAGE_NO_PIPELINE)
      return
    }
    setIsCreateModalOpen(true)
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
      <BoardToolbar
        pipelines={kanban.pipelines}
        activePipelineId={kanban.activePipelineId}
        setActivePipelineId={kanban.setActivePipelineId}
        searchQuery={kanban.searchQuery}
        setSearchQuery={kanban.setSearchQuery}
        showClosedDeals={kanban.showClosedDeals}
        setShowClosedDeals={kanban.setShowClosedDeals}
        isUnsortedPanelOpen={isUnsortedPanelOpen}
        setIsUnsortedPanelOpen={setIsUnsortedPanelOpen}
        onCreateDeal={handleCreateDeal}
      />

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

          <UnsortedPanel
            isOpen={isUnsortedPanelOpen}
            onClose={() => setIsUnsortedPanelOpen(false)}
            onAccepted={kanban.fetchBoard}
          />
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

      <AddStageDialog
        isOpen={stageManagement.isStageModalOpen}
        onOpenChange={stageManagement.setIsStageModalOpen}
        stageName={stageManagement.newStageName}
        onStageNameChange={stageManagement.setNewStageName}
        stageType={stageManagement.newStageType as StageType}
        onStageTypeChange={stageManagement.setNewStageType}
        onSubmit={() => kanban.activePipelineId && stageManagement.handleAddStage(kanban.activePipelineId)}
        isLoading={stageManagement.isAddingStage}
      />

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
    return <BoardLoadingSkeleton />
  }

  return (
    <Suspense fallback={<BoardLoadingSkeleton showSpinner />}>
      <DealsProvider>
        <DealsBoardInner />
      </DealsProvider>
    </Suspense>
  )
}
