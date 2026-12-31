'use client'

import { useState } from 'react'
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

/** Qiymat URL'da turadi va kechikib yangilanadi: mahalliy qoralamasiz klaviaturada yozilayotgan yil har raqamda o'chib ketardi */
function DateFilterInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [draft, setDraft] = useState(value)
  const [prevValue, setPrevValue] = useState(value)
  if (value !== prevValue) {
    setPrevValue(value)
    setDraft(value)
  }

  return (
    <Input
      type="date"
      aria-label={label}
      value={draft}
      onChange={(e) => {
        const next = e.target.value
        setDraft(next)
        // Yil to'liq yozilmaguncha ("0002-12-29") filtr o'zgarmaydi
        if (!next || next >= '1000') onChange(next)
      }}
      className="h-8 w-32.5 rounded-lg border-none bg-transparent text-xs focus-visible:ring-0"
    />
  )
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
  const triggerClassName =
    'h-9 rounded-xl border-border/70 bg-neutral-50 dark:bg-neutral-900/65 font-semibold shadow-sm backdrop-blur-xl transition hover:bg-neutral-50/75 dark:hover:bg-neutral-800/80 focus:ring-primary/25'

  return (
    <div className="flex flex-wrap gap-3 items-center">
      <Select value={period} onValueChange={setPeriod}>
        <SelectTrigger aria-label="Davr" className={`${triggerClassName} w-35`}>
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
          <div className="flex items-center gap-2 rounded-xl border border-border/70 bg-neutral-50 dark:bg-neutral-900/65 p-1 shadow-sm backdrop-blur-xl">
            <DateFilterInput label="Boshlanish sanasi" value={startDate} onChange={setStartDate} />
            <span className="text-neutral-500 dark:text-neutral-400">-</span>
            <DateFilterInput label="Tugash sanasi" value={endDate} onChange={setEndDate} />
            <CalendarIcon size={14} className="text-neutral-500 dark:text-neutral-400 mr-1" />
          </div>
          {validationError ? (
            <p className="text-xs text-amber-600 dark:text-amber-400">{validationError}</p>
          ) : null}
        </div>
      )}

      <Select value={pipelineId} onValueChange={setPipelineId}>
        <SelectTrigger aria-label="Voronka" className={`${triggerClassName} w-45`}>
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
        <SelectTrigger aria-label="Filial" className={`${triggerClassName} w-45`}>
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
