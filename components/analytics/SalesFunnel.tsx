'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { RefreshCcw } from 'lucide-react'

import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  AnalyticsFetchError,
  fetchAnalyticsJson,
  formatAnalyticsMoney,
  otherCurrencyNote,
} from '@/components/analytics/analytics-client'
import { useWorkspaceSettings } from '@/lib/client/hooks/use-workspace-settings'

interface FunnelStage {
  stageId: string
  stageName: string
  color: string
  count: number
  won: number
  lost: number
  active: number
  percentage: number
  value: number
}

interface FunnelData {
  funnel: FunnelStage[]
  pipeline: { id: string; name: string } | null
  pipelines: { id: string; name: string }[]
  totalDeals: number
  currency?: string
  otherCurrencyDealCount?: number
}

const PERIOD_LABELS = {
  '7d': "So'nggi 7 kunda yaratilgan bitimlar",
  '30d': "So'nggi 30 kunda yaratilgan bitimlar",
  '90d': "So'nggi 90 kunda yaratilgan bitimlar",
  '365d': "So'nggi 365 kunda yaratilgan bitimlar",
  all: 'Butun davrdagi bitimlar',
}

const fetchFunnel = (url: string) => fetchAnalyticsJson<FunnelData>(url)

export function SalesFunnel({ period = '30d' }: { period?: keyof typeof PERIOD_LABELS }) {
  const [selectedPipeline, setSelectedPipeline] = useState<string>('')
  const { settings } = useWorkspaceSettings()

  const params = new URLSearchParams({ period })
  if (selectedPipeline) params.set('pipelineId', selectedPipeline)

  const { data, error, isLoading, isValidating, mutate } = useSWR<FunnelData, AnalyticsFetchError>(
    `/api/analytics/funnel?${params.toString()}`,
    fetchFunnel,
    { revalidateOnFocus: false, keepPreviousData: true }
  )

  if (isLoading && !data) {
    return (
      <div className="rounded-xl border border-border bg-neutral-50 dark:bg-neutral-900 p-6">
        <div className="h-6 w-40 animate-pulse rounded bg-neutral-200 dark:bg-neutral-800 mb-4" />
        <div className="space-y-3">
          {[1, 2, 3, 4].map(i => (
            <div key={i} className="h-10 animate-pulse rounded bg-neutral-200 dark:bg-neutral-800" style={{ width: `${100 - i * 15}%` }} />
          ))}
        </div>
      </div>
    )
  }

  if (!data) {
    const isForbidden = error?.status === 401 || error?.status === 403
    return (
      <div className="rounded-xl border border-border bg-neutral-50 dark:bg-neutral-900 p-6">
        <h3 className="text-sm font-semibold">Sotuv voronkasi</h3>
        <p className="mt-2 text-xs text-neutral-500 dark:text-neutral-400">
          {isForbidden
            ? "Sotuv voronkasini ko'rish huquqi yo'q."
            : error?.message || "Voronka ma'lumotlari yuklanmadi."}
        </p>
        {!isForbidden ? (
          <Button variant="outline" size="sm" className="mt-3 h-7 px-2 text-xs" onClick={() => void mutate()} disabled={isValidating}>
            <RefreshCcw className={`mr-1.5 h-3.5 w-3.5 ${isValidating ? 'animate-spin' : ''}`} />
            Qayta urinish
          </Button>
        ) : null}
      </div>
    )
  }

  // Bosqichsiz yoki tanlangandan keyin o'chirilgan voronkadan ham boshqasiga o'tish mumkin bo'lsin.
  const header = (
    <div className="flex items-center justify-between mb-4">
      <div>
        <h3 className="text-sm font-semibold">Sotuv voronkasi</h3>
        <p className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">{PERIOD_LABELS[period]}</p>
      </div>
      {data.pipelines.some(p => p.id !== data.pipeline?.id) && (
        <Select
          value={data.pipelines.some(p => p.id === selectedPipeline) ? selectedPipeline : data.pipeline?.id ?? ''}
          onValueChange={setSelectedPipeline}
        >
          <SelectTrigger aria-label="Voronka" className="h-7 min-w-40 rounded-md px-2 text-xs">
            <SelectValue placeholder="Voronka" />
          </SelectTrigger>
          <SelectContent>
          {data.pipelines.map(p => (
            <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
          ))}
          </SelectContent>
        </Select>
      )}
    </div>
  )

  if (data.funnel.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-neutral-50 dark:bg-neutral-900 p-5">
        {header}
        <p className="py-6 text-center text-sm text-neutral-500 dark:text-neutral-400">
          Voronka ma'lumotlari mavjud emas
        </p>
      </div>
    )
  }

  const currency = data.currency ?? settings?.defaultCurrency ?? 'USD'
  const currencyNote = otherCurrencyNote(data.otherCurrencyDealCount)
  const maxCount = Math.max(...data.funnel.map(s => s.count), 1)

  return (
    <div className="rounded-xl border border-border bg-neutral-50 dark:bg-neutral-900 p-5">
      {header}

      <div className="space-y-2">
        {data.funnel.map((stage, i) => {
          const widthPct = Math.max((stage.count / maxCount) * 100, 8)
          return (
            <div key={stage.stageId} className="group">
              <div className="flex items-center gap-3">
                <div className="w-24 shrink-0 text-right">
                  <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400">{stage.stageName}</span>
                </div>
                <div className="flex-1 min-w-0">
                  <div
                    className={cn(
                      // Eng kichik kenglik: aks holda son va foiz ustma-ust tushadi
                      "relative h-9 min-w-18 rounded-md transition-all duration-300 group-hover:opacity-90",
                      i === 0 && "rounded-t-lg",
                      i === data.funnel.length - 1 && "rounded-b-lg"
                    )}
                    style={{ width: `${widthPct}%` }}
                  >
                    {/* Shaffoflik faqat fonga: yozuvga ham ta'sir qilsa, oxirgi bosqichlar o'qilmaydi */}
                    <div
                      className="absolute inset-0 rounded-[inherit]"
                      style={{
                        backgroundColor: stage.color || '#6366f1',
                        opacity: 0.15 + (0.85 * (data.funnel.length - i) / data.funnel.length),
                      }}
                    />
                    <div className="absolute inset-0 flex items-center justify-between gap-2 px-3 text-neutral-950 dark:text-neutral-50">
                      <span className="text-xs font-bold">{stage.count}</span>
                      <span className="text-[10px]">{stage.percentage}%</span>
                    </div>
                  </div>
                </div>
                <div className="w-20 shrink-0 text-right">
                  <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                    {formatAnalyticsMoney(stage.value, currency, { compact: true })}
                  </span>
                </div>
              </div>
            </div>
          )
        })}
      </div>

      <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
        <span className="text-xs text-neutral-500 dark:text-neutral-400">Jami: {data.totalDeals} ta bitim</span>
        <span className="text-xs text-neutral-500 dark:text-neutral-400">
          {data.pipeline?.name}
        </span>
      </div>
      {currencyNote ? (
        <p className="mt-2 text-[11px] text-neutral-500 dark:text-neutral-400">{currencyNote}</p>
      ) : null}
    </div>
  )
}
