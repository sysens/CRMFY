'use client'

import { Loader2, Plus, RefreshCw, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { STAGE_TYPE_OPTIONS } from './types'
import type { OrgUnitScopeOption, StageType } from './types'

interface PipelinesSettingsToolbarProps {
  searchQuery: string
  onSearchChange: (v: string) => void
  newPipelineName: string
  onNewPipelineNameChange: (v: string) => void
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
  pipelinesLength: number
}

export function PipelinesSettingsToolbar({
  searchQuery,
  onSearchChange,
  newPipelineName,
  onNewPipelineNameChange,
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
  pipelinesLength,
}: PipelinesSettingsToolbarProps) {
  return (
    <div className="rounded-lg border border-border bg-neutral-50 dark:bg-neutral-900 p-4">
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
        <div className="flex items-center gap-2 rounded-md border border-border bg-neutral-200/30 dark:bg-neutral-800/30 px-3 py-1.5">
          <Label className="text-xs text-neutral-500 dark:text-neutral-400 whitespace-nowrap">Yangi voronka</Label>
          <Input
            placeholder="Voronka nomi"
            value={newPipelineName}
            onChange={(e) => onNewPipelineNameChange(e.target.value)}
            className="h-8 w-36"
          />
          <Select value={newPipelineOrgUnitId} onValueChange={onNewPipelineOrgUnitIdChange}>
            <SelectTrigger className="h-8 w-44">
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
          <Button size="sm" className="h-8" onClick={onCreatePipeline} disabled={creatingPipeline || !newPipelineName.trim()}>
            {creatingPipeline ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            <span className="ml-1">Qo'shish</span>
          </Button>
        </div>
        <Select value={stageTypeFilter} onValueChange={(v) => onStageTypeFilterChange(v as StageType | 'all')}>
          <SelectTrigger className="h-9 w-32">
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
        <Button variant="outline" size="sm" className="h-9" onClick={onOpenAddStage} disabled={pipelinesLength === 0}>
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
