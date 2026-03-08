'use client'

import React, { useEffect, useState, Suspense } from 'react'
import * as Sentry from '@sentry/nextjs'
import { useSearchParams, useRouter } from 'next/navigation'
import { toast } from 'sonner'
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
    canSelectDeals,
    pipelinePermissions,
    selectedDealId,
    setSelectedDealId,
  } = useDealsContext()

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false)
  const [automationStage, setAutomationStage] = useState<{ id: string; name: string } | null>(null)

  const searchParams = useSearchParams()
  const router = useRouter()
  const urlDealId = searchParams?.get('id')

  useEffect(() => {
    if (urlDealId) {
      setSelectedDealId(urlDealId)
    }
  }, [urlDealId, setSelectedDealId])

  const handleCloseDetail = () => {
    setSelectedDealId(null)
    if (urlDealId) {
      const params = new URLSearchParams(searchParams?.toString() ?? '')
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
    return <BoardLoadingSkeleton title="Bitimlar" />
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-border/60 bg-gradient-to-b from-background via-background to-muted/20 shadow-xs">
      <BoardToolbar
        pipelines={kanban.pipelines}
        activePipelineId={kanban.activePipelineId}
        setActivePipelineId={kanban.setActivePipelineId}
        searchQuery={kanban.searchQuery}
        setSearchQuery={kanban.setSearchQuery}
        showClosedDeals={kanban.showClosedDeals}
        setShowClosedDeals={kanban.setShowClosedDeals}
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
        <div className="relative flex flex-1 overflow-hidden bg-muted/[0.18]">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_left,hsl(var(--primary)/0.07),transparent_38%),radial-gradient(circle_at_bottom_right,hsl(var(--muted-foreground)/0.06),transparent_32%)]" />
          <div className="relative flex-1 overflow-x-auto">
            <div className="flex h-full min-w-max gap-4 px-4 py-4 md:px-5">
              {kanban.filteredColumns.map((col) => (
                <KanbanColumn
                  key={col.id}
                  column={col}
                  selectedDeals={bulkActions.selectedDeals}
                  canSelectDeals={canSelectDeals}
                  onSelectDeal={bulkActions.toggleDealSelection}
                  onDealClick={setSelectedDealId}
                  canEditStage={pipelinePermissions.canEdit}
                  canDeleteStage={pipelinePermissions.canDelete}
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
                canCreateStage={pipelinePermissions.canCreate}
                onClick={() => pipelinePermissions.canCreate && stageManagement.setIsStageModalOpen(true)}
              />
            </div>
          </div>
        </div>

        {canSelectDeals && (
          <BulkActionsBar
            selectedCount={bulkActions.selectedDeals.size}
            columns={kanban.columns}
            onMove={(stageId) => bulkActions.handleBulkAction('move', stageId)}
            onDelete={() => bulkActions.handleBulkAction('delete')}
            onCancel={bulkActions.clearSelection}
            isBulkMoving={bulkActions.isBulkMoving}
            isBulkDeleting={bulkActions.isBulkDeleting}
          />
        )}

        <DragOverlay dropAnimation={dropAnimation}>
          {dragDrop.activeDeal ? <DealCard deal={dragDrop.activeDeal} /> : null}
        </DragOverlay>
      </DndContext>

      {selectedDealId && (
        <DealDetailModal
          dealId={selectedDealId}
          onClose={handleCloseDetail}
          onUpdated={() => {
            void kanban.fetchBoard()
          }}
        />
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
