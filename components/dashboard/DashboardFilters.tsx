'use client'

import { Calendar as CalendarIcon } from 'lucide-react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Input } from '@/components/ui/input'

interface DashboardFiltersProps {
  period: string
  setPeriod: (v: string) => void
  pipelineId: string
  setPipelineId: (v: string) => void
  branchId: string
  setBranchId: (v: string) => void
  startDate: string
  setStartDate: (v: string) => void
  endDate: string
  setEndDate: (v: string) => void
  validationError?: string | null
  allPipelines: { id: string; name: string }[]
  allBranches: { id: string; name: string }[]
}

export function DashboardFilters({
  period, setPeriod,
  pipelineId, setPipelineId,
  branchId, setBranchId,
  startDate, setStartDate,
  endDate, setEndDate,
  validationError,
  allPipelines,
  allBranches,
}: DashboardFiltersProps) {
  return (
    <div className="flex flex-wrap gap-3 items-center">
      <Select value={period} onValueChange={setPeriod}>
        <SelectTrigger className="w-[140px] font-bold">
          <SelectValue placeholder="Davr" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="today">Bugun</SelectItem>
          <SelectItem value="yesterday">Kecha</SelectItem>
          <SelectItem value="last7days">Oxirgi 7 kun</SelectItem>
          <SelectItem value="thisMonth">Shu oy</SelectItem>
          <SelectItem value="lastMonth">O'tgan oy</SelectItem>
          <SelectItem value="thisYear">Shu yil</SelectItem>
          <SelectItem value="custom">Erkin davr</SelectItem>
          <SelectItem value="all">Barcha vaqt</SelectItem>
        </SelectContent>
      </Select>

      {period === 'custom' && (
        <div className="flex flex-col gap-1 animate-in fade-in slide-in-from-left-2 duration-200">
          <div className="flex items-center gap-2 bg-card p-1 rounded-md border border-border">
            <Input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="h-8 w-[130px] text-xs border-none focus-visible:ring-0"
            />
            <span className="text-muted-foreground">-</span>
            <Input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="h-8 w-[130px] text-xs border-none focus-visible:ring-0"
            />
            <CalendarIcon size={14} className="text-muted-foreground mr-1" />
          </div>
          {validationError ? (
            <p className="text-xs text-amber-600 dark:text-amber-400">{validationError}</p>
          ) : null}
        </div>
      )}

      <Select value={pipelineId} onValueChange={setPipelineId}>
        <SelectTrigger className="w-[180px]">
          <SelectValue placeholder="Barcha voronkalar" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Barcha voronkalar</SelectItem>
          {allPipelines.map((p) => (
            <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select value={branchId} onValueChange={setBranchId}>
        <SelectTrigger className="w-[180px]">
          <SelectValue placeholder="Barcha filiallar" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Barcha filiallar</SelectItem>
          {allBranches.map((b) => (
            <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
