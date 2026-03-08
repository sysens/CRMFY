'use client'

import React from 'react'
import { Search, Download, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { useRouter } from 'next/navigation'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { formatCurrencyValue } from '@/lib/currency'
import { cn } from '@/lib/utils'
import {
  LABEL_SELECT_PIPELINE,
  LABEL_EXPORT,
  LABEL_NEW_DEAL,
  MESSAGE_NO_PIPELINE,
  TEXT_PIPELINE_DEFAULT,
  TEXT_SHOW_CLOSED,
  TEXT_HIDE_CLOSED,
  PLACEHOLDER_SEARCH,
} from '../constants'

interface Pipeline {
  id: string
  name: string
}

interface BoardToolbarProps {
  pipelines: Pipeline[]
  activePipelineId: string | null
  setActivePipelineId: (id: string) => void
  searchQuery: string
  setSearchQuery: (query: string) => void
  showClosedDeals: boolean
  setShowClosedDeals: (show: boolean) => void
  dealsCount: number
  overdueCount: number
  totalValue: number
  currency?: string
  onCreateDeal: () => void
}

export function BoardToolbar({
  pipelines,
  activePipelineId,
  setActivePipelineId,
  searchQuery,
  setSearchQuery,
  showClosedDeals,
  setShowClosedDeals,
  dealsCount,
  overdueCount,
  totalValue,
  currency = 'USD',
  onCreateDeal,
}: BoardToolbarProps) {
  const compactInProgressLabel = 'Jarayonda'
  const compactOverdueLabel = 'Kechikkan'
  const compactValueLabel = 'Qiymat'
  const router = useRouter()

  const currentPipelineName = pipelines.find(p => p.id === activePipelineId)?.name || TEXT_PIPELINE_DEFAULT
  const formattedTotalValue = formatCurrencyValue(totalValue / 100, currency, {
    locale: 'en-US',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })

  const handleCreateDeal = () => {
    if (!activePipelineId) {
      toast.error(MESSAGE_NO_PIPELINE)
      return
    }
    onCreateDeal()
  }

  return (
    <div className="border-b border-border bg-card px-3 py-3 md:px-4">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate text-base font-semibold tracking-tight text-foreground">
              {currentPipelineName}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1 xl:min-w-[320px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={16} />
              <Input
                type="text"
                placeholder={PLACEHOLDER_SEARCH}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-8 rounded-md border-border bg-background pl-9 shadow-none"
              />
            </div>

            <div className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 text-xs">
              <span className="text-muted-foreground">{compactInProgressLabel}</span>
              <span className="font-semibold text-foreground">{dealsCount}</span>
            </div>

            <div className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 text-xs">
              <span className="text-muted-foreground">{compactOverdueLabel}</span>
              <span className="font-semibold text-destructive">{overdueCount}</span>
            </div>

            <div className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 text-xs">
              <span className="text-muted-foreground">{compactValueLabel}</span>
              <span className="font-semibold text-foreground">{formattedTotalValue}</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 xl:justify-end">
          <Button
            variant="outline"
            size="sm"
            className={cn(
              'h-8 rounded-md border-border px-3 text-sm font-medium shadow-none transition-colors',
              showClosedDeals
                ? 'border-primary/20 bg-primary/10 text-primary hover:bg-primary/15'
                : 'text-muted-foreground hover:bg-muted/60'
            )}
            onClick={() => setShowClosedDeals(!showClosedDeals)}
          >
            {showClosedDeals ? TEXT_HIDE_CLOSED : TEXT_SHOW_CLOSED}
          </Button>

          {pipelines.length > 1 && (
            <Select value={activePipelineId || ''} onValueChange={setActivePipelineId}>
              <SelectTrigger className="h-8 min-w-48 rounded-md border-border bg-background shadow-none">
                <SelectValue placeholder={LABEL_SELECT_PIPELINE} />
              </SelectTrigger>
              <SelectContent>
                {pipelines.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <Button
            variant="outline"
            size="sm"
            className="h-8 rounded-md border-border px-3 text-sm font-medium text-muted-foreground shadow-none hover:bg-muted/60"
            onClick={() => router.push('/api/deals/export')}
          >
            <Download size={16} className="mr-2" /> {LABEL_EXPORT}
          </Button>

          <Button
            size="sm"
            className="h-8 rounded-md px-3 text-sm font-medium shadow-none"
            onClick={handleCreateDeal}
          >
            <Plus size={16} className="mr-2" /> {LABEL_NEW_DEAL}
          </Button>
        </div>
      </div>
    </div>
  )
}
