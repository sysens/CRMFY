'use client'

import { TrendingUp, TrendingDown, DollarSign, Users, Target, BarChart3 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { LoadError } from '@/components/analytics/LoadError'
import { formatAnalyticsMoney } from '@/components/analytics/analytics-client'

export interface RoiMetricsSummary {
  totalRevenue: number
  totalSpend: number
  totalProfit: number
  overallRoi: number
  roas: number
  cac: number
  ltv: number
  newCustomers: number
  totalLeads: number
  conversionRate: number
}

interface RoiMetricsProps {
  /** `/api/analytics/roi` javobidagi `metrics` (sahifa SWR'i orqali olinadi — qayta so'rov yo'q). */
  metrics?: RoiMetricsSummary | null
  currency: string
  /** false bo'lsa — xarajatga asoslangan ko'rsatkichlar (foyda/xarajat/ROAS/CAC) yashiriladi. */
  spendVisible?: boolean
  isLoading?: boolean
  errorMessage?: string | null
  onRetry: () => void
}

/** Yashirilgan yoki hisoblash uchun ma'lumoti yo'q qiymat */
const HIDDEN_VALUE = '—'

export function RoiMetrics({ metrics, currency, spendVisible = true, isLoading = false, errorMessage = null, onRetry }: RoiMetricsProps) {
  if (isLoading && !metrics) {
    return (
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        {[1, 2, 3, 4, 5, 6].map(i => (
          <div key={i} className="h-28 animate-pulse rounded-xl border border-border bg-neutral-200 dark:bg-neutral-800" />
        ))}
      </div>
    )
  }

  if (!metrics) {
    if (!errorMessage) return null
    return (
      <LoadError
        message={`ROI ko'rsatkichlari yuklanmadi: ${errorMessage}`}
        onRetry={onRetry}
        isRetrying={isLoading}
        className="rounded-xl border border-border bg-neutral-50 dark:bg-neutral-900 p-4 text-xs"
      />
    )
  }

  const m = metrics
  const money = (value: number) => formatAnalyticsMoney(value, currency, { compact: true })
  const spendHiddenNote = "Faqat to'liq ruxsat bilan"
  // Xarajat kiritilmagan bo'lsa 0% — natija emas: ko'rsatkichni hisoblab bo'lmaydi.
  const hasSpend = spendVisible && m.totalSpend > 0
  const noSpendValue = spendVisible ? 'Hisoblanmadi' : HIDDEN_VALUE

  // Jami daromad, ROI va yutilgan bitimlar soni sahifaning yuqori kartalarida: bu yerda takrorlanmaydi
  const cards = [
    {
      label: 'Jami foyda',
      value: spendVisible ? money(m.totalProfit) : HIDDEN_VALUE,
      icon: !spendVisible || m.totalProfit >= 0 ? TrendingUp : TrendingDown,
      color: !spendVisible || m.totalProfit >= 0 ? 'text-emerald-500 bg-emerald-500/10' : 'text-red-500 bg-red-500/10',
      subtitle: spendVisible ? 'Daromad - Xarajat' : spendHiddenNote,
    },
    {
      label: 'Jami xarajat',
      value: spendVisible ? money(m.totalSpend) : HIDDEN_VALUE,
      icon: DollarSign,
      color: 'text-amber-500 bg-amber-500/10',
      subtitle: spendVisible ? 'Marketing xarajatlari' : spendHiddenNote,
    },
    {
      label: 'ROAS',
      value: hasSpend ? `${m.roas.toFixed(2)}x` : noSpendValue,
      icon: BarChart3,
      color: !hasSpend || m.roas >= 1 ? 'text-orange-500 bg-orange-500/10' : 'text-amber-500 bg-amber-500/10',
      subtitle: spendVisible ? 'Reklama samarasi' : spendHiddenNote,
    },
    {
      label: 'CAC',
      value: hasSpend && m.newCustomers > 0 ? money(m.cac) : noSpendValue,
      icon: Target,
      color: 'text-violet-500 bg-violet-500/10',
      subtitle: spendVisible ? "Mijoz jalb qilish narxi" : spendHiddenNote,
    },
    {
      label: 'LTV',
      value: m.ltv > 0 ? money(m.ltv) : HIDDEN_VALUE,
      icon: Users,
      color: 'text-indigo-500 bg-indigo-500/10',
      subtitle: `${m.newCustomers} yangi mijoz`,
    },
    {
      label: 'Konversiya',
      value: m.totalLeads > 0 ? `${m.conversionRate}%` : HIDDEN_VALUE,
      icon: TrendingUp,
      color: m.conversionRate > 5 ? 'text-emerald-500 bg-emerald-500/10' : 'text-amber-500 bg-amber-500/10',
      subtitle: `${m.totalLeads} ta liddan yutilgani`,
    },
  ]

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
      {cards.map(({ label, value, icon: Icon, color, subtitle }) => (
        <div key={label} className="rounded-xl border border-border bg-neutral-50 dark:bg-neutral-900 p-4 transition-shadow hover:shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">{label}</span>
            <div className={cn('flex h-7 w-7 items-center justify-center rounded-md', color)}>
              <Icon className="h-3.5 w-3.5" />
            </div>
          </div>
          <p className="mt-2 text-lg font-bold">{value}</p>
          <p className="mt-0.5 text-[10px] text-neutral-500 dark:text-neutral-400">{subtitle}</p>
        </div>
      ))}
    </div>
  )
}
