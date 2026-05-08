'use client'

import { useState, useEffect } from 'react'
import { TrendingUp, TrendingDown, DollarSign, Users, Target, BarChart3 } from 'lucide-react'
import { cn } from '@/lib/utils'

interface MetricsSummary {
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

interface RoiData {
  metrics?: MetricsSummary
}

function formatCurrency(value: number): string {
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`
  return `$${value.toFixed(0)}`
}

export function RoiMetrics() {
  const [data, setData] = useState<RoiData | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetch('/api/analytics/roi')
      .then(r => r.json())
      .then(d => { setData(d); setLoading(false) })
      .catch(() => setLoading(false))
  }, [])

  if (loading) {
    return (
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        {[1, 2, 3, 4, 5, 6].map(i => (
          <div key={i} className="h-28 animate-pulse rounded-xl border border-border bg-neutral-200 dark:bg-neutral-800" />
        ))}
      </div>
    )
  }

  const m = data?.metrics
  if (!m) return null

  const cards = [
    {
      label: 'Jami daromad',
      value: formatCurrency(m.totalRevenue),
      icon: DollarSign,
      color: 'text-emerald-500 bg-emerald-500/10',
      subtitle: `Foyda: ${formatCurrency(m.totalProfit)}`,
    },
    {
      label: 'ROI',
      value: `${m.overallRoi.toFixed(1)}%`,
      icon: m.overallRoi >= 0 ? TrendingUp : TrendingDown,
      color: m.overallRoi >= 0 ? 'text-emerald-500 bg-emerald-500/10' : 'text-red-500 bg-red-500/10',
      subtitle: `Xarajat: ${formatCurrency(m.totalSpend)}`,
    },
    {
      label: 'ROAS',
      value: `${m.roas.toFixed(2)}x`,
      icon: BarChart3,
      color: m.roas >= 1 ? 'text-orange-500 bg-orange-500/10' : 'text-amber-500 bg-amber-500/10',
      subtitle: 'Reklama samarasi',
    },
    {
      label: 'CAC',
      value: formatCurrency(m.cac),
      icon: Target,
      color: 'text-violet-500 bg-violet-500/10',
      subtitle: "Mijoz olish narxi",
    },
    {
      label: 'LTV',
      value: formatCurrency(m.ltv),
      icon: Users,
      color: 'text-indigo-500 bg-indigo-500/10',
      subtitle: `${m.newCustomers} yangi mijoz`,
    },
    {
      label: 'Konversiya',
      value: `${m.conversionRate}%`,
      icon: TrendingUp,
      color: m.conversionRate > 5 ? 'text-emerald-500 bg-emerald-500/10' : 'text-amber-500 bg-amber-500/10',
      subtitle: `${m.totalLeads} ta liddan`,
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
