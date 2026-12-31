'use client'

import React, { Suspense, useEffect, useMemo, useState } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { toast } from 'sonner'
import {
  DndContext,
  KeyboardCode,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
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
import { Button } from '@/components/ui/button'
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
import { WorkflowDragOverlay } from '@/components/kanban/WorkflowDragOverlay'
import {
  getWorkflowColumnId,
  SortableWorkflowKanbanColumn,
  workflowAutoScroll,
  workflowCardCollisionDetection,
  workflowColumnSortableId,
} from '@/components/kanban/SortableWorkflowKanbanColumn'
import { buildDragAccessibility } from '@/components/kanban/workflow-drag-accessibility'

// Kartada Enter bitimni ochadi, sudrash faqat Probel bilan boshlanadi
const DRAG_KEYBOARD_CODES = {
  start: [KeyboardCode.Space],
  cancel: [KeyboardCode.Esc],
  end: [KeyboardCode.Space, KeyboardCode.Enter, KeyboardCode.Tab],
}

function DealsBoardInner() {
  const {
    kanban,
    bulkActions,
    stageManagement,
    dragDrop,
    canSelectDeals,
    dealPermissions,
    canViewAutomations,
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
    useSensor(MouseSensor, {
      activationConstraint: { distance: 8 },
    }),
    // Telefonda barmoq surilsa taxta aylanadi, karta bosib turilgandan keyingina ko'tariladi
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 8 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: DRAG_KEYBOARD_CODES,
    }),
  )

  const dragAccessibility = useMemo(
    () =>
      buildDragAccessibility(
        kanban.filteredColumns.map((column) => ({ id: column.id, title: column.title, cards: column.deals }))
      ),
    [kanban.filteredColumns]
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

        kanban.setColumns(arrayMove(kanban.columns, activeIndex, overIndex))
        try {
          // Qolgan bosqichlarni server o'zi suradi va qayta raqamlaydi
          await api.request(`/api/stages/${activeColumnId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ order: overIndex + 1 }),
          })
          await kanban.fetchBoard()
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "Bosqichlar tartibini saqlab bo'lmadi")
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

  const editingStagePosition = editingStageColumn
    ? kanban.columns.findIndex((column) => column.id === editingStageColumn.id) + 1
    : 0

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
          ...(value.order !== editingStagePosition ? { order: value.order } : {}),
          stageType: editingStageColumn.stageType || 'normal',
        }),
      })
      setEditingStageColumn(null)
      await kanban.fetchBoard()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Bosqichni saqlab bo'lmadi")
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
        canExport={dealPermissions.canExport}
        onCreateDeal={dealPermissions.canCreate ? handleCreateDeal : undefined}
        onOpenAutomation={
          canViewAutomations
            ? () => {
                setAutomationStageId(kanban.columns[0]?.id ?? null)
                setIsAutomationOpen(true)
              }
            : undefined
        }
        filterLabels={kanban.urlFilterLabels}
        onClearFilters={kanban.clearUrlFilters}
      />

      {kanban.loadError ? (
        <div
          role="alert"
          className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center text-sm text-neutral-500 dark:text-neutral-400"
        >
          {kanban.loadError}
          <Button type="button" variant="outline" size="sm" onClick={kanban.retryLoad}>
            Qayta urinish
          </Button>
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={workflowCardCollisionDetection}
          autoScroll={workflowAutoScroll}
          accessibility={dragAccessibility}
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
                        isFiltered={kanban.isFiltered}
                        onShowClosed={() => kanban.setShowClosedDeals(true)}
                        selectedDeals={bulkActions.selectedDeals}
                        canSelectDeals={canSelectDeals}
                        canMoveDeals={dealPermissions.canEdit}
                        onSelectDeal={bulkActions.toggleDealSelection}
                        onDealClick={setSelectedDealId}
                        canEditStage={pipelinePermissions.canEdit}
                        canDeleteStage={pipelinePermissions.canDelete}
                        canViewAutomations={canViewAutomations}
                        editingStageId={stageManagement.editingStageId}
                        stageNameInput={stageManagement.stageNameInput}
                        stageTypeInput={stageManagement.stageTypeInput}
                        dragHandleProps={pipelinePermissions.canEdit ? dragHandleProps : undefined}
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
                        onAddDeal={dealPermissions.canCreate ? handleCreateDeal : undefined}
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
            canMove={dealPermissions.canEdit}
            canDelete={dealPermissions.canDelete}
            onMove={(stageId) => bulkActions.handleBulkAction('move', stageId)}
            onDelete={() => bulkActions.handleBulkAction('delete')}
            onCancel={bulkActions.clearSelection}
            isBulkMoving={bulkActions.isBulkMoving}
            isBulkDeleting={bulkActions.isBulkDeleting}
          />
        )}

        <WorkflowDragOverlay dropAnimation={dropAnimation}>
          {dragDrop.activeDeal ? (
            <DealCard deal={dragDrop.activeDeal} showEducationBadges={showEducationBadges} />
          ) : null}
        </WorkflowDragOverlay>
      </DndContext>
      )}

      {selectedDealId && (
        <DealDetailModal
          key={selectedDealId}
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
          canAssignOwner={dealPermissions.canAssignOwner}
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
        initialOrder={editingStagePosition}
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
