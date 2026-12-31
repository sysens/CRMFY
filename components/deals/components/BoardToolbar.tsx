'use client'

import React from 'react'
import { Bot, Download, Eye, EyeOff, Plus, Search } from 'lucide-react'
import { toast } from 'sonner'
import { useSearchParams } from 'next/navigation'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SplitActionButton } from '@/components/ui/split-action-button'
import { formatCurrencyTotals } from '../utils/formatters'
import {
  LABEL_PIPELINE,
  LABEL_SELECT_PIPELINE,
  LABEL_EXPORT,
  LABEL_FILTER,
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
  /** Valyuta bo'yicha jami qiymat (cents) */
  totalsByCurrency: Record<string, number>
  /** Workspace asosiy valyutasi (bitimlar bo'lmasa shu valyutada 0 ko'rsatiladi) */
  defaultCurrency?: string | null
  canExport: boolean
  /** Berilmasa "Yangi bitim" tugmasi ko'rsatilmaydi (ruxsat yo'q) */
  onCreateDeal?: () => void
  /** Berilmasa "Robotlar" ko'rsatilmaydi (ruxsat yo'q) */
  onOpenAutomation?: () => void
  /** Havola bilan qo'yilgan filtrlar: ko'rinmasa, bitimlar yo'qolgandek tuyuladi */
  filterLabels?: string[]
  onClearFilters?: () => void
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
  totalsByCurrency,
  defaultCurrency,
  canExport,
  onCreateDeal,
  onOpenAutomation,
  filterLabels = [],
  onClearFilters,
}: BoardToolbarProps) {
  const compactInProgressLabel = 'Jarayonda'
  const compactOverdueLabel = 'Kechikkan'
  const compactValueLabel = 'Qiymat'
  const searchParams = useSearchParams()

  // Turli valyutalar qo'shib yuborilmaydi: har bir valyuta alohida ko'rsatiladi.
  const formattedTotalValue = formatCurrencyTotals(totalsByCurrency, defaultCurrency)

  const handleCreateDeal = () => {
    if (!activePipelineId) {
      toast.error(MESSAGE_NO_PIPELINE)
      return
    }
    onCreateDeal?.()
  }

  const handleExport = async () => {
    const params = new URLSearchParams(searchParams?.toString() ?? '')
    if (activePipelineId) params.set('pipelineId', activePipelineId)
    else params.delete('pipelineId')
    if (searchQuery.trim()) params.set('search', searchQuery.trim())
    else params.delete('search')
    params.set('showClosed', showClosedDeals ? 'true' : 'false')

    const toastId = toast.loading('Eksport tayyorlanmoqda...')
    try {
      const res = await fetch(`/api/deals/export?${params.toString()}`, { credentials: 'include' })
      if (!res.ok) {
        toast.error(
          res.status === 429
            ? "Eksport juda ko'p so'raldi. Birozdan keyin qayta urinib ko'ring."
            : 'Eksportda xatolik',
          { id: toastId }
        )
        return
      }
      const url = window.URL.createObjectURL(await res.blob())
      const link = document.createElement('a')
      link.href = url
      link.download = `bitimlar-eksport-${new Date().toLocaleDateString('sv-SE')}.csv`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.URL.revokeObjectURL(url)
      toast.success('Eksport muvaffaqiyatli yakunlandi', { id: toastId })
    } catch {
      toast.error('Eksportda xatolik', { id: toastId })
    }
  }

  return (
    // z-20: backdrop-blur alohida qatlam ochadi, usiz telefonda "Amallar" paneli taxta ostida qolib bosilmaydi
    <div className="relative z-20 border-b border-neutral-200/70 bg-neutral-100/42 px-3 py-2 backdrop-blur-2xl dark:border-neutral-800/80 dark:bg-neutral-900/42">
      <div className="flex flex-wrap items-center gap-2">
        {pipelines.length > 0 && (
          <Select value={activePipelineId || ''} onValueChange={setActivePipelineId}>
            <SelectTrigger aria-label={LABEL_PIPELINE} className="h-8 min-w-44 rounded-xl border-neutral-200/70 bg-neutral-50/78 text-sm shadow-none dark:border-neutral-800 dark:bg-neutral-950/70">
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
          <span className="whitespace-nowrap font-semibold text-neutral-950 dark:text-neutral-50">{formattedTotalValue}</span>
        </div>

        <div className="relative ml-auto flex flex-wrap items-center gap-2 max-sm:w-full">
          <div className="relative w-[200px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500 dark:text-neutral-400" size={16} />
            <Input
              type="text"
              aria-label="Bitimlarni qidirish"
              placeholder={PLACEHOLDER_SEARCH}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-8 rounded-xl border-neutral-200/70 bg-neutral-50/75 pl-9 text-sm shadow-none dark:border-neutral-800 dark:bg-neutral-950/70"
            />
          </div>

          <SplitActionButton
            className="w-28"
            mainLabel="Amallar"
            items={[
              {
                icon: showClosedDeals ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />,
                label: showClosedDeals ? TEXT_HIDE_CLOSED : TEXT_SHOW_CLOSED,
                onClick: () => setShowClosedDeals(!showClosedDeals),
              },
              ...(onOpenAutomation
                ? [{
                    icon: <Bot className="h-4 w-4" />,
                    label: 'Robotlar',
                    onClick: () => {
                      if (activePipelineId) onOpenAutomation()
                    },
                  }]
                : []),
              ...(canExport
                ? [{
                    icon: <Download className="h-4 w-4" />,
                    label: LABEL_EXPORT,
                    onClick: () => void handleExport(),
                  }]
                : []),
            ]}
          />

          {onCreateDeal ? (
            <Button
              size="sm"
              className="h-8 rounded-xl px-3 text-sm font-semibold shadow-none"
              onClick={handleCreateDeal}
            >
              <Plus size={16} className="mr-2" /> {LABEL_NEW_DEAL}
            </Button>
          ) : null}
        </div>
      </div>

      {filterLabels.length > 0 ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
          <span>{LABEL_FILTER}:</span>
          {filterLabels.map((label) => (
            <Badge key={label} variant="secondary">{label}</Badge>
          ))}
          <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={onClearFilters}>
            Tozalash
          </Button>
        </div>
      ) : null}
    </div>
  )
}
