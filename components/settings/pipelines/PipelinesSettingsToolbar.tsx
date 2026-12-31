'use client'

import { Loader2, Plus, RefreshCw, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { PIPELINE_ENTITY_LABELS, STAGE_TYPE_OPTIONS } from './types'
import type { OrgUnitScopeOption, PipelineEntityType, StageType } from './types'

interface PipelinesSettingsToolbarProps {
  searchQuery: string
  onSearchChange: (v: string) => void
  canCreatePipeline: boolean
  newPipelineName: string
  onNewPipelineNameChange: (v: string) => void
  newPipelineEntityType: PipelineEntityType
  onNewPipelineEntityTypeChange: (v: PipelineEntityType) => void
  newPipelineOrgUnitId: string
  onNewPipelineOrgUnitIdChange: (v: string) => void
  orgUnits: OrgUnitScopeOption[]
  onCreatePipeline: () => void
  creatingPipeline: boolean
  stageTypeFilter: StageType | 'all'
  onStageTypeFilterChange: (v: StageType | 'all') => void
  onRefresh: () => void
  refreshing: boolean
  onOpenAddStage: () => void
  canAddStage: boolean
}

export function PipelinesSettingsToolbar({
  searchQuery,
  onSearchChange,
  canCreatePipeline,
  newPipelineName,
  onNewPipelineNameChange,
  newPipelineEntityType,
  onNewPipelineEntityTypeChange,
  newPipelineOrgUnitId,
  onNewPipelineOrgUnitIdChange,
  orgUnits,
  onCreatePipeline,
  creatingPipeline,
  stageTypeFilter,
  onStageTypeFilterChange,
  onRefresh,
  refreshing,
  onOpenAddStage,
  canAddStage,
}: PipelinesSettingsToolbarProps) {
  return (
    <div className="rounded-lg bg-neutral-50 dark:bg-neutral-900">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500 dark:text-neutral-400" />
          <Input
            placeholder="Bosqich bo'yicha qidirish..."
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            className="h-9 w-52 pl-9"
          />
        </div>
        {canCreatePipeline ? (
          <form
            className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-neutral-200/30 dark:bg-neutral-800/30 px-3 py-1.5"
            onSubmit={(e) => {
              e.preventDefault()
              onCreatePipeline()
            }}
          >
            <Label htmlFor="new-pipeline-name" className="text-xs text-neutral-500 dark:text-neutral-400 whitespace-nowrap">
              Yangi voronka
            </Label>
            <Input
              id="new-pipeline-name"
              placeholder="Voronka nomi"
              maxLength={100}
              value={newPipelineName}
              onChange={(e) => onNewPipelineNameChange(e.target.value)}
              className="h-8 w-36"
            />
            <Select
              value={newPipelineEntityType}
              onValueChange={(v) => onNewPipelineEntityTypeChange(v as PipelineEntityType)}
            >
              <SelectTrigger className="h-8 w-28" aria-label="Voronka turi">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="deals">{PIPELINE_ENTITY_LABELS.deals}</SelectItem>
                <SelectItem value="leads">{PIPELINE_ENTITY_LABELS.leads}</SelectItem>
              </SelectContent>
            </Select>
            <Select value={newPipelineOrgUnitId} onValueChange={onNewPipelineOrgUnitIdChange}>
              <SelectTrigger className="h-8 w-44" aria-label="Yangi voronka bo'limi">
                <SelectValue placeholder="Bo'limni tanlang" />
              </SelectTrigger>
              <SelectContent>
                {orgUnits.map((orgUnit) => (
                  <SelectItem key={orgUnit.id} value={orgUnit.id}>
                    {orgUnit.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button type="submit" size="sm" className="h-8" disabled={creatingPipeline || !newPipelineName.trim()}>
              {creatingPipeline ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              <span className="ml-1">Qo'shish</span>
            </Button>
          </form>
        ) : null}
        <Select value={stageTypeFilter} onValueChange={(v) => onStageTypeFilterChange(v as StageType | 'all')}>
          <SelectTrigger className="h-9 w-44" aria-label="Bosqich turi">
            <SelectValue placeholder="Turi" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Barcha turlar</SelectItem>
            {STAGE_TYPE_OPTIONS.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button variant="outline" size="sm" className="h-9" onClick={onOpenAddStage} disabled={!canAddStage}>
          <Plus className="h-4 w-4" />
          <span className="ml-1">Yangi bosqich</span>
        </Button>
        <Button variant="outline" size="sm" className="h-9 ml-auto" onClick={onRefresh} disabled={refreshing}>
          {refreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          <span className="ml-1">Yangilash</span>
        </Button>
      </div>
    </div>
  )
}
