'use client'

import React from 'react'
import { Bot, Download, Eye, EyeOff, Plus, Search } from 'lucide-react'
import { toast } from 'sonner'
import { useRouter, useSearchParams } from 'next/navigation'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { RunActionButton } from '@/components/ui/run-action-button'
import { SplitActionButton } from '@/components/ui/split-action-button'
import { formatCurrencyValue } from '@/lib/currency'
import {
  LABEL_SELECT_PIPELINE,
  LABEL_EXPORT,
  LABEL_NEW_DEAL,
  MESSAGE_NO_PIPELINE,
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
  onOpenAutomation?: () => void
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
  onOpenAutomation,
}: BoardToolbarProps) {
  const compactInProgressLabel = 'Jarayonda'
  const compactOverdueLabel = 'Kechikkan'
  const compactValueLabel = 'Qiymat'
  const router = useRouter()
  const searchParams = useSearchParams()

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

  const handleExport = () => {
    const params = new URLSearchParams(searchParams?.toString() ?? '')
    if (activePipelineId) params.set('pipelineId', activePipelineId)
    else params.delete('pipelineId')
    if (searchQuery.trim()) params.set('search', searchQuery.trim())
    else params.delete('search')
    params.set('showClosed', showClosedDeals ? 'true' : 'false')
    router.push(`/api/deals/export?${params.toString()}`)
  }

  return (
    <div className="border-b border-neutral-200/70 bg-neutral-100/42 px-3 py-2.5 backdrop-blur-2xl md:px-4 dark:border-neutral-800/80 dark:bg-neutral-900/42">
      <div className="flex flex-wrap items-center gap-2">
        {pipelines.length > 0 && (
          <Select value={activePipelineId || ''} onValueChange={setActivePipelineId}>
            <SelectTrigger className="h-9 min-w-48 rounded-xl border-neutral-200/70 bg-neutral-50/78 shadow-none dark:border-neutral-800 dark:bg-neutral-950/70">
              <SelectValue placeholder={LABEL_SELECT_PIPELINE} />
            </SelectTrigger>
            <SelectContent className="rounded-2xl border-neutral-200/70 bg-neutral-50/95 backdrop-blur-xl dark:border-neutral-800 dark:bg-neutral-950/95">
              {pipelines.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        <div className="inline-flex h-8 items-center gap-1.5 rounded-full border border-neutral-200/70 bg-neutral-50/70 px-2.5 text-xs shadow-sm backdrop-blur dark:border-neutral-800 dark:bg-neutral-900/70">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          <span className="text-neutral-500 dark:text-neutral-400">{compactInProgressLabel}</span>
          <span className="font-semibold text-neutral-950 dark:text-neutral-50">{dealsCount}</span>
        </div>

        <div className="inline-flex h-8 items-center gap-1.5 rounded-full border border-neutral-200/70 bg-neutral-50/70 px-2.5 text-xs shadow-sm backdrop-blur dark:border-neutral-800 dark:bg-neutral-900/70">
          <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
          <span className="text-neutral-500 dark:text-neutral-400">{compactOverdueLabel}</span>
          <span className="font-semibold text-destructive">{overdueCount}</span>
        </div>

        <div className="inline-flex h-8 items-center gap-1.5 rounded-full border border-neutral-200/70 bg-neutral-50/70 px-2.5 text-xs shadow-sm backdrop-blur dark:border-neutral-800 dark:bg-neutral-900/70">
          <span className="h-1.5 w-1.5 rounded-full bg-orange-500" />
          <span className="text-neutral-500 dark:text-neutral-400">{compactValueLabel}</span>
          <span className="font-semibold text-neutral-950 dark:text-neutral-50">{formattedTotalValue}</span>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div className="relative w-[200px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500 dark:text-neutral-400" size={16} />
            <Input
              type="text"
              placeholder={PLACEHOLDER_SEARCH}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-9 rounded-xl border-neutral-200/70 bg-neutral-50/75 pl-9 shadow-none dark:border-neutral-800 dark:bg-neutral-950/70"
            />
          </div>

          <SplitActionButton
            className="w-28"
            mainLabel="Ko'rsatish"
            mainIcon={showClosedDeals ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            items={[
              {
                icon: showClosedDeals ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />,
                label: showClosedDeals ? TEXT_HIDE_CLOSED : TEXT_SHOW_CLOSED,
                onClick: () => setShowClosedDeals(!showClosedDeals),
              },
              {
                icon: <Bot className="h-4 w-4" />,
                label: 'Robotlar',
                onClick: () => {
                  if (activePipelineId) onOpenAutomation?.()
                },
              },
            ]}
          />

          <div onClick={handleExport} className="scale-[0.58] origin-center">
            <RunActionButton
              steps={[
                { id: 1, label: 'Bitimlar tayyorlanmoqda', icon: Download },
                { id: 2, label: 'CSV yigʻilmoqda', icon: Download },
                { id: 3, label: 'Fayl yuborilmoqda', icon: Download },
              ]}
            />
          </div>

          <Button
            size="sm"
            className="h-9 rounded-xl bg-orange-500 px-3 text-sm font-semibold text-neutral-950 shadow-none hover:bg-orange-400"
            onClick={handleCreateDeal}
          >
            <Plus size={16} className="mr-2" /> {LABEL_NEW_DEAL}
          </Button>
        </div>
      </div>
    </div>
  )
}
