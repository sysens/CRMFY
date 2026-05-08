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
import type { OrgUnitScopeOption, Pipeline } from './types'

interface PipelineSelectProps {
  pipelines: Pipeline[]
  orgUnits: OrgUnitScopeOption[]
  pipelineNames: Record<string, string>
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
  pipelines,
  orgUnits,
  pipelineNames,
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

  return (
    <div className="rounded-lg border border-border bg-neutral-50 dark:bg-neutral-900 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Voronka</label>
          {pipelines.length === 0 ? (
            <span className="text-sm text-neutral-500 dark:text-neutral-400">Voronka yo'q</span>
          ) : selectedPipeline && editPipelineId === selectedPipeline.id ? (
            <div className="flex items-center gap-2">
              <Input
                value={editPipelineName}
                onChange={(e) => onEditPipelineNameChange(e.target.value)}
                className="h-9 w-56"
                autoFocus
              />
              <Select value={editPipelineOrgUnitId} onValueChange={onEditPipelineOrgUnitIdChange}>
                <SelectTrigger className="h-9 w-48">
                  <SelectValue placeholder="Bo'lim" />
                </SelectTrigger>
                <SelectContent>
                  {orgUnits.map((orgUnit) => (
                    <SelectItem key={orgUnit.id} value={orgUnit.id}>
                      {orgUnit.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                size="sm"
                className="h-9"
                onClick={() => onSaveRename(selectedPipeline.id)}
                disabled={renamingPipelineId !== null || !editPipelineName.trim()}
              >
                {renamingPipelineId !== null ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              </Button>
              <Button size="sm" variant="ghost" className="h-9" onClick={onCancelEdit}>
                Bekor
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Select
                value={selectedPipelineId ?? ''}
                onValueChange={(v) => onSelectPipelineId(v || null)}
              >
                <SelectTrigger className="h-9 w-64">
                  <SelectValue placeholder="Voronkani tanlang" />
                </SelectTrigger>
                <SelectContent>
                  {pipelines.map((p) => {
                    const departmentName = p.orgUnit?.type === 'DEPARTMENT' ? p.orgUnit.name : p.department?.name ?? ''
                    return (
                      <SelectItem key={p.id} value={p.id}>
                        {(pipelineNames[p.id] ?? p.name) + (departmentName ? ` · ${departmentName}` : '')} ({p.stages.length} bosqich)
                      </SelectItem>
                    )
                  })}
                </SelectContent>
              </Select>
              {selectedPipeline && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="icon" className="h-9 w-9">
                      <MoreVertical className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => onOpenEditPipeline(selectedPipeline)}>
                      Nomini o'zgartirish
                    </DropdownMenuItem>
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
