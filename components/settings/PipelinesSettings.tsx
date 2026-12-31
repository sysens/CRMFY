'use client'

import { Loader2 } from 'lucide-react'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { usePipelinesSettings } from './pipelines/usePipelinesSettings'
import { PipelinesSettingsToolbar } from './pipelines/PipelinesSettingsToolbar'
import { PipelineSelect } from './pipelines/PipelineSelect'
import { PipelinesStagesTable } from './pipelines/PipelinesStagesTable'
import { AddStageDialog } from './pipelines/AddStageDialog'
import { EditStageDialog } from './pipelines/EditStageDialog'
import type { PipelinePermissions } from './pipelines/types'

const FULL_ACCESS: PipelinePermissions = {
  createPipeline: true,
  editPipeline: true,
  deletePipeline: true,
  createStage: true,
  editStage: true,
  deleteStage: true,
}

export default function PipelinesSettings({ permissions = FULL_ACCESS }: { permissions?: PipelinePermissions }) {
  const { newPipelineEntityType, setNewPipelineEntityType, pipelines, selectedPipelineId, setSelectedPipelineId, selectedPipeline, hasData, isLoading, isValidating, refreshing, setRefreshing, revalidate, displayError, searchQuery, setSearchQuery, stageTypeFilter, setStageTypeFilter, rowsPerPage, setRowsPerPage, stagePage, setStagePage, filteredStages, paginatedStages, totalStagePages, newPipelineName, setNewPipelineName, newPipelineOrgUnitId, setNewPipelineOrgUnitId, orgUnits, creatingPipeline, handleCreatePipeline, deletingPipelineId, renamingPipelineId, handleRenamePipeline, handleDeletePipeline, editPipelineId, editPipelineName, editPipelineOrgUnitId, setEditPipelineName, setEditPipelineOrgUnitId, setEditPipelineId, openEditPipeline, addStageOpen, setAddStageOpen, addStagePipelineId, setAddStagePipelineId, addStageName, setAddStageName, addStageColor, setAddStageColor, addStageType, setAddStageType, handleCreateStage, savingStageId, deletingStageId, handleDeleteStage, editStage, setEditStage, editStageName, setEditStageName, editStageColor, setEditStageColor, editStageType, setEditStageType, editStageOrder, setEditStageOrder, handleUpdateStage, openEditStage, } = usePipelinesSettings()

  // Arizalar doskasi bosqichlarni qat'iy holatlar bilan tartib raqami bo'yicha juftlaydi
  const stagesLocked = selectedPipeline?.entityType === 'applications'

  const handleRefresh = () => {
    setRefreshing(true)
    revalidate().finally(() => setRefreshing(false))
  }

  const handleOpenAddStage = () => {
    setAddStagePipelineId(selectedPipelineId)
    setAddStageOpen(true)
  }

  const handleEditStage = (stage: { id: string; name: string; color: string; order: number; stageType: string }) => {
    if (!selectedPipeline) return
    openEditStage({
      ...stage,
      stageType: stage.stageType as 'normal' | 'won' | 'lost',
      pipelineId: selectedPipeline.id,
      pipelineName: selectedPipeline.name,
    })
  }

  return (
    <Card>
      <CardHeader className="space-y-4">
        <PipelinesSettingsToolbar
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          canCreatePipeline={permissions.createPipeline}
          newPipelineName={newPipelineName}
          onNewPipelineNameChange={setNewPipelineName}
          newPipelineEntityType={newPipelineEntityType}
          onNewPipelineEntityTypeChange={setNewPipelineEntityType}
          newPipelineOrgUnitId={newPipelineOrgUnitId}
          onNewPipelineOrgUnitIdChange={setNewPipelineOrgUnitId}
          orgUnits={orgUnits}
          onCreatePipeline={() => void handleCreatePipeline()}
          creatingPipeline={creatingPipeline}
          stageTypeFilter={stageTypeFilter}
          onStageTypeFilterChange={setStageTypeFilter}
          onRefresh={handleRefresh}
          refreshing={refreshing || isValidating}
          onOpenAddStage={handleOpenAddStage}
          canAddStage={permissions.createStage && pipelines.length > 0 && !stagesLocked}
        />

        {hasData && (
        <PipelineSelect
          canEdit={permissions.editPipeline}
          canDelete={permissions.deletePipeline}
          pipelines={pipelines}
          orgUnits={orgUnits}
          selectedPipelineId={selectedPipelineId}
          onSelectPipelineId={setSelectedPipelineId}
          editPipelineId={editPipelineId}
          editPipelineName={editPipelineName}
          editPipelineOrgUnitId={editPipelineOrgUnitId}
          onEditPipelineNameChange={setEditPipelineName}
          onEditPipelineOrgUnitIdChange={setEditPipelineOrgUnitId}
          onOpenEditPipeline={openEditPipeline}
            onSaveRename={(id) => void handleRenamePipeline(id)}
            onCancelEdit={() => setEditPipelineId(null)}
            onDeletePipeline={(id) => void handleDeletePipeline(id)}
            deletingPipelineId={deletingPipelineId}
            renamingPipelineId={renamingPipelineId}
          />
        )}

        {displayError && (
          <div className="rounded-lg border border-destructive/20 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {displayError}
          </div>
        )}
      </CardHeader>

      <CardContent className="space-y-4">
        {isLoading && !hasData ? (
          <div className="flex items-center gap-2 rounded-lg border border-border bg-neutral-50 dark:bg-neutral-900 p-6 text-neutral-500 dark:text-neutral-400 text-sm">
            <Loader2 className="h-4 w-4 animate-spin" /> Voronkalar yuklanmoqda...
          </div>
        ) : null}

        {!isLoading && !hasData && !displayError ? (
          <div className="rounded-lg border border-border bg-neutral-50 dark:bg-neutral-900 p-6 text-sm text-neutral-500 dark:text-neutral-400">
            Hozircha voronkalar yo'q.
            {permissions.createPipeline ? <> &quot;Yangi voronka&quot; orqali bittasini yarating.</> : null}
          </div>
        ) : null}

        {hasData && selectedPipeline && (
          <>
            <div className="rounded-lg border border-border bg-neutral-50 dark:bg-neutral-900 px-4 py-2">
              <h3 className="wrap-anywhere text-sm font-medium text-neutral-950 dark:text-neutral-50">Bosqichlar — {selectedPipeline.name}</h3>
              {stagesLocked ? (
                <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                  Bu bosqichlar ariza holatlariga bog'langan: ularni qo'shib, o'chirib yoki tartibini o'zgartirib bo'lmaydi.
                </p>
              ) : null}
            </div>
            <PipelinesStagesTable
              stages={paginatedStages}
              totalCount={filteredStages.length}
              pipelineHasStages={selectedPipeline.stages.length > 0}
              onEditStage={permissions.editStage ? handleEditStage : undefined}
              onDeleteStage={
                stagesLocked || !permissions.deleteStage ? undefined : (id) => void handleDeleteStage(id)
              }
              deletingStageId={deletingStageId}
              rowsPerPage={rowsPerPage}
              onRowsPerPageChange={setRowsPerPage}
              stagePage={stagePage}
              totalPages={totalStagePages}
              onPageChange={setStagePage}
            />
          </>
        )}

        {hasData && !selectedPipeline && (
          <div className="rounded-lg border border-border bg-neutral-50 dark:bg-neutral-900 p-6 text-sm text-neutral-500 dark:text-neutral-400">
            Voronka tanlang.
          </div>
        )}
      </CardContent>

      <AddStageDialog
        open={addStageOpen}
        onOpenChange={setAddStageOpen}
        pipelines={pipelines.filter((p) => p.entityType !== 'applications')}
        selectedPipelineId={addStagePipelineId ?? selectedPipelineId}
        onSelectedPipelineIdChange={setAddStagePipelineId}
        name={addStageName}
        onNameChange={setAddStageName}
        color={addStageColor}
        onColorChange={setAddStageColor}
        stageType={addStageType}
        onStageTypeChange={setAddStageType}
        onSubmit={() => void handleCreateStage()}
        saving={savingStageId === 'new'}
      />

      <EditStageDialog
        stage={editStage}
        onClose={() => setEditStage(null)}
        name={editStageName}
        onNameChange={setEditStageName}
        color={editStageColor}
        onColorChange={setEditStageColor}
        stageType={editStageType}
        onStageTypeChange={setEditStageType}
        order={editStageOrder}
        onOrderChange={setEditStageOrder}
        orderLocked={stagesLocked}
        onSave={() => void handleUpdateStage()}
        saving={savingStageId === editStage?.id}
      />
    </Card>
  )
}
