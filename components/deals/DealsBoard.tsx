'use client'

import React, { Suspense, useEffect, useState } from 'react'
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
  type DragCancelEvent,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import {
  arrayMove,
  horizontalListSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
} from '@dnd-kit/sortable'
import { MESSAGE_NO_PIPELINE } from './constants'

import { DealCard } from './DealCard'
import { DealDetailModal } from './DealDetailModal'
import { CreateDealModal } from './CreateDealModal'
import { StageAutomationModal } from './StageAutomationModal'
import { KanbanColumn, AddStageButton } from './KanbanColumn'
import { BulkActionsBar } from './BulkActionsBar'
import { BoardToolbar } from './components/BoardToolbar'
import { BoardLoadingSkeleton } from './components/BoardLoadingSkeleton'
import { AddStageDialog, type StageType } from './components/AddStageDialog'
import { DealsProvider, useDealsContext } from './context/DealsContext'
import { api } from '@/lib/client/api'
import { useWorkspaceSettings } from '@/lib/client/hooks/use-workspace-settings'
import type { DealColumn } from './types'
import { WorkflowBoardEditDialog, type WorkflowBoardEditValue } from '@/components/kanban/WorkflowBoardEditDialog'
import {
  getWorkflowColumnId,
  SortableWorkflowKanbanColumn,
  workflowColumnSortableId,
} from '@/components/kanban/SortableWorkflowKanbanColumn'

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
  const { settings: workspaceSettings, isEnabled } = useWorkspaceSettings()
  const showEducationBadges = isEnabled('education')

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false)
  const [createInitialStageId, setCreateInitialStageId] = useState<string | null>(null)
  const [automationStageId, setAutomationStageId] = useState<string | null>(null)
  const [isAutomationOpen, setIsAutomationOpen] = useState(false)
  const [editingStageColumn, setEditingStageColumn] = useState<DealColumn | null>(null)
  const [savingStageEditId, setSavingStageEditId] = useState<string | null>(null)
  const [collapsedStageIds, setCollapsedStageIds] = useState<Set<string>>(new Set())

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

  const handleCreateDeal = (stageId?: string | null) => {
    if (!kanban.activePipelineId) {
      toast.error(MESSAGE_NO_PIPELINE)
      return
    }
    setCreateInitialStageId(stageId ?? null)
    setIsCreateModalOpen(true)
  }

  const activePipelineName = kanban.pipelines.find((pipeline) => pipeline.id === kanban.activePipelineId)?.name
  const automationStages = kanban.columns.map((column) => ({
    id: column.id,
    name: column.title,
  }))
  const toggleCollapsedStage = (stageId: string) => {
    setCollapsedStageIds((current) => {
      const next = new Set(current)
      if (next.has(stageId)) {
        next.delete(stageId)
      } else {
        next.add(stageId)
      }
      return next
    })
  }

  const isColumnDrag = (event: DragStartEvent | DragOverEvent | DragEndEvent | DragCancelEvent) =>
    event.active.data.current?.type === 'WorkflowColumn'

  const handleBoardDragStart = (event: DragStartEvent) => {
    if (isColumnDrag(event)) return
    dragDrop.handleDragStart(event)
  }

  const handleBoardDragOver = (event: DragOverEvent) => {
    if (isColumnDrag(event)) return
    dragDrop.handleDragOver(event)
  }

  const handleBoardDragEnd = async (event: DragEndEvent) => {
    const activeColumnId = getWorkflowColumnId(String(event.active.id))
    const overColumnId = event.over ? getWorkflowColumnId(String(event.over.id)) : null

    if (activeColumnId && overColumnId) {
      if (activeColumnId !== overColumnId) {
        const activeIndex = kanban.columns.findIndex((column) => column.id === activeColumnId)
        const overIndex = kanban.columns.findIndex((column) => column.id === overColumnId)
        if (activeIndex < 0 || overIndex < 0) return

        const reorderedColumns = arrayMove(kanban.columns, activeIndex, overIndex)
        kanban.setColumns(reorderedColumns)
        try {
          await Promise.all(
            reorderedColumns.map((column, index) =>
              api.request(`/api/stages/${column.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  color: column.color,
                  name: column.title,
                  order: index,
                  stageType: column.stageType || 'normal',
                }),
              })
            )
          )
          await kanban.fetchBoard()
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "Board tartibini saqlab bo'lmadi")
          await kanban.fetchBoard()
        }
      }
      return
    }

    await dragDrop.handleDragEnd(event)
  }

  const handleBoardDragCancel = (event: DragCancelEvent) => {
    if (isColumnDrag(event)) return
    dragDrop.handleDragCancel(event)
  }

  const handleSaveStageEdit = async (value: WorkflowBoardEditValue) => {
    if (!editingStageColumn) return

    setSavingStageEditId(editingStageColumn.id)
    try {
      await api.request(`/api/stages/${editingStageColumn.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          color: value.color,
          name: value.title,
          order: value.order,
          stageType: editingStageColumn.stageType || 'normal',
        }),
      })
      setEditingStageColumn(null)
      await kanban.fetchBoard()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Boardni saqlab bo'lmadi")
    } finally {
      setSavingStageEditId(null)
    }
  }

  if (kanban.isLoading && kanban.columns.length === 0) {
    return <BoardLoadingSkeleton title="Bitimlar" />
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-neutral-200/70 bg-neutral-100/45 shadow-sm backdrop-blur-2xl dark:border-neutral-800/80 dark:bg-neutral-900/45">
      <BoardToolbar
        pipelines={kanban.pipelines}
        activePipelineId={kanban.activePipelineId}
        setActivePipelineId={kanban.setActivePipelineId}
        searchQuery={kanban.searchQuery}
        setSearchQuery={kanban.setSearchQuery}
        showClosedDeals={kanban.showClosedDeals}
        setShowClosedDeals={kanban.setShowClosedDeals}
        dealsCount={kanban.totalDealsCount}
        overdueCount={kanban.overdueCount}
        totalsByCurrency={kanban.totalsByCurrency}
        defaultCurrency={workspaceSettings?.defaultCurrency}
        onCreateDeal={handleCreateDeal}
        onOpenAutomation={() => {
          setAutomationStageId(kanban.columns[0]?.id ?? null)
          setIsAutomationOpen(true)
        }}
      />

        <DndContext
          sensors={sensors}
          collisionDetection={closestCorners}
          onDragStart={handleBoardDragStart}
          onDragOver={handleBoardDragOver}
          onDragEnd={handleBoardDragEnd}
          onDragCancel={handleBoardDragCancel}
        >
        <div className="relative flex flex-1 overflow-hidden bg-neutral-50/20 dark:bg-neutral-950/20">
          <div className="relative flex-1 overflow-x-auto">
            <div className="flex h-full min-w-max gap-3 px-3 py-3 md:px-4">
              <SortableContext
                items={kanban.filteredColumns.map((column) => workflowColumnSortableId(column.id))}
                strategy={horizontalListSortingStrategy}
              >
                {kanban.filteredColumns.map((col) => (
                  <SortableWorkflowKanbanColumn key={col.id} id={col.id}>
                    {(dragHandleProps) => (
                      <KanbanColumn
                        column={col}
                        collapsed={collapsedStageIds.has(col.id)}
                        showEducationBadges={showEducationBadges}
                        isLoadingMore={kanban.loadingMoreColumnIds.has(col.id)}
                        onLoadMore={kanban.loadMoreColumn}
                        selectedDeals={bulkActions.selectedDeals}
                        canSelectDeals={canSelectDeals}
                        onSelectDeal={bulkActions.toggleDealSelection}
                        onDealClick={setSelectedDealId}
                        canEditStage={pipelinePermissions.canEdit}
                        canDeleteStage={pipelinePermissions.canDelete}
                        editingStageId={stageManagement.editingStageId}
                        stageNameInput={stageManagement.stageNameInput}
                        stageTypeInput={stageManagement.stageTypeInput}
                        dragHandleProps={dragHandleProps}
                        onEditStage={() => setEditingStageColumn(col)}
                        onStageNameChange={stageManagement.setStageNameInput}
                        onStageTypeChange={stageManagement.setStageTypeInput}
                        onSaveStage={stageManagement.handleRenameStage}
                        onCancelEdit={() => stageManagement.setEditingStageId(null)}
                        onDeleteStage={stageManagement.handleDeleteStage}
                        onAutomation={(id) => {
                          setAutomationStageId(id)
                          setIsAutomationOpen(true)
                        }}
                        onAddDeal={handleCreateDeal}
                        onToggleCollapsed={toggleCollapsedStage}
                      />
                    )}
                  </SortableWorkflowKanbanColumn>
                ))}
              </SortableContext>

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
          {dragDrop.activeDeal ? (
            <DealCard deal={dragDrop.activeDeal} showEducationBadges={showEducationBadges} />
          ) : null}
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
          initialStageId={createInitialStageId}
          onClose={() => {
            setIsCreateModalOpen(false)
            setCreateInitialStageId(null)
          }}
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

      {kanban.activePipelineId && isAutomationOpen && (
        <StageAutomationModal 
          stageId={automationStageId}
          pipelineId={kanban.activePipelineId}
          pipelineName={activePipelineName}
          stages={automationStages}
          isOpen={isAutomationOpen}
          onClose={() => setIsAutomationOpen(false)}
        />
      )}
      <WorkflowBoardEditDialog
        open={Boolean(editingStageColumn)}
        initialTitle={editingStageColumn?.title ?? ''}
        initialColor={editingStageColumn?.color ?? '#FF7A3F'}
        initialOrder={editingStageColumn ? kanban.columns.findIndex((column) => column.id === editingStageColumn.id) : 0}
        isSaving={savingStageEditId === editingStageColumn?.id}
        onOpenChange={(open) => {
          if (!open) setEditingStageColumn(null)
        }}
        onSave={(value) => void handleSaveStageEdit(value)}
      />
    </div>
  )
}

export function DealsBoard() {
  return (
    <Suspense fallback={<BoardLoadingSkeleton showSpinner />}>
      <DealsProvider>
        <DealsBoardInner />
      </DealsProvider>
    </Suspense>
  )
}
