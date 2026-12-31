'use client'

import { Loader2, MoreVertical, Save, Trash } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Badge } from '@/components/ui/badge'
import { PIPELINE_ENTITY_LABELS } from './types'
import type { OrgUnitScopeOption, Pipeline } from './types'

interface PipelineSelectProps {
  canEdit: boolean
  canDelete: boolean
  pipelines: Pipeline[]
  orgUnits: OrgUnitScopeOption[]
  selectedPipelineId: string | null
  onSelectPipelineId: (id: string | null) => void
  editPipelineId: string | null
  editPipelineName: string
  editPipelineOrgUnitId: string
  onEditPipelineNameChange: (v: string) => void
  onEditPipelineOrgUnitIdChange: (v: string) => void
  onOpenEditPipeline: (p: Pipeline) => void
  onSaveRename: (id: string) => void
  onCancelEdit: () => void
  onDeletePipeline: (id: string) => void
  deletingPipelineId: string | null
  renamingPipelineId: string | null
}

export function PipelineSelect({
  canEdit,
  canDelete,
  pipelines,
  orgUnits,
  selectedPipelineId,
  onSelectPipelineId,
  editPipelineId,
  editPipelineName,
  editPipelineOrgUnitId,
  onEditPipelineNameChange,
  onEditPipelineOrgUnitIdChange,
  onOpenEditPipeline,
  onSaveRename,
  onCancelEdit,
  onDeletePipeline,
  deletingPipelineId,
  renamingPipelineId,
}: PipelineSelectProps) {
  const selectedPipeline = pipelines.find((p) => p.id === selectedPipelineId)
  // Filial yoki jamoaga biriktirilgan voronkaning joriy bo'g'ini ham tanlovda ko'rinadi
  const currentOrgUnit = selectedPipeline?.orgUnit
  const orgUnitOptions =
    currentOrgUnit && !orgUnits.some((unit) => unit.id === currentOrgUnit.id) ? [currentOrgUnit, ...orgUnits] : orgUnits

  return (
    <div className="bg-neutral-50 dark:bg-neutral-900">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="pipeline-select" className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Voronka</label>
          {pipelines.length === 0 ? (
            <span className="text-sm text-neutral-500 dark:text-neutral-400">Voronka yo'q</span>
          ) : selectedPipeline && editPipelineId === selectedPipeline.id ? (
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                onSaveRename(selectedPipeline.id)
              }}
            >
              <Input
                aria-label="Voronka nomi"
                maxLength={100}
                value={editPipelineName}
                onChange={(e) => onEditPipelineNameChange(e.target.value)}
                className="h-9 w-56"
                autoFocus
              />
              <Select value={editPipelineOrgUnitId} onValueChange={onEditPipelineOrgUnitIdChange}>
                <SelectTrigger className="h-9 w-48" aria-label="Voronka bo'limi">
                  <SelectValue placeholder="Bo'lim" />
                </SelectTrigger>
                <SelectContent>
                  {orgUnitOptions.map((orgUnit) => (
                    <SelectItem key={orgUnit.id} value={orgUnit.id}>
                      {orgUnit.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                type="submit"
                size="sm"
                className="h-9"
                aria-label="Voronkani saqlash"
                disabled={renamingPipelineId !== null || !editPipelineName.trim()}
              >
                {renamingPipelineId !== null ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              </Button>
              <Button type="button" size="sm" variant="ghost" className="h-9" onClick={onCancelEdit}>
                Bekor
              </Button>
            </form>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={selectedPipelineId ?? ''}
                onValueChange={(v) => onSelectPipelineId(v || null)}
              >
                <SelectTrigger id="pipeline-select" className="h-9 w-64">
                  <SelectValue placeholder="Voronkani tanlang" />
                </SelectTrigger>
                <SelectContent>
                  {pipelines.map((p) => {
                    const departmentName = p.orgUnit?.type === 'DEPARTMENT' ? p.orgUnit.name : p.department?.name ?? ''
                    return (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name + (departmentName ? ` · ${departmentName}` : '')} ({p.stages.length} bosqich)
                      </SelectItem>
                    )
                  })}
                </SelectContent>
              </Select>
              {selectedPipeline && (
                <Badge variant="outline" title="Voronka turi">
                  {PIPELINE_ENTITY_LABELS[selectedPipeline.entityType ?? 'deals']}
                </Badge>
              )}
              {selectedPipeline && (canEdit || canDelete) && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="icon" className="h-9 w-9" aria-label="Voronka amallari">
                      <MoreVertical className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {canEdit ? (
                      <DropdownMenuItem onClick={() => onOpenEditPipeline(selectedPipeline)}>
                        Nomini o'zgartirish
                      </DropdownMenuItem>
                    ) : null}
                    {canDelete ? (
                      <DropdownMenuItem
                        className="text-destructive"
                        onClick={() => onDeletePipeline(selectedPipeline.id)}
                        disabled={deletingPipelineId === selectedPipeline.id}
                      >
                        {deletingPipelineId === selectedPipeline.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Trash className="h-4 w-4" />
                        )}
                        <span className="ml-2">O'chirish</span>
                      </DropdownMenuItem>
                    ) : null}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
