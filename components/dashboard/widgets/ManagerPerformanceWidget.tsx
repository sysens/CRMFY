'use client'

import * as React from 'react'
import { BadgeDollarSign, CircleUserRound } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import type { ManagerStats } from '../types'

interface ManagerPerformanceWidgetProps {
  managers: ManagerStats[]
  onClickManager: (ownerId: string) => void
}

interface ManagerDistributionItem {
  id: string
  name: string
  dealCount: number
  totalValueCents: number
  widthPercent: number
  colorClassName: string
  iconColorClassName: string
}

const managerColors = [
  { bar: 'bg-[#FF7A3F]', icon: 'text-[#FF7A3F]' },
  { bar: 'bg-orange-500', icon: 'text-orange-400' },
  { bar: 'bg-orange-500', icon: 'text-orange-500' },
  { bar: 'bg-emerald-500', icon: 'text-emerald-400' },
  { bar: 'bg-violet-500', icon: 'text-violet-400' },
  { bar: 'bg-rose-500', icon: 'text-rose-400' },
] as const

export function ManagerPerformanceWidget({ managers, onClickManager }: ManagerPerformanceWidgetProps) {
  const distribution = React.useMemo(() => buildDistribution(managers), [managers])

  return (
    <Card className="h-full min-h-[320px] overflow-hidden border-border/70 bg-neutral-50/70 dark:bg-neutral-900/60 font-mono text-neutral-950 dark:text-neutral-50 shadow-lg backdrop-blur-2xl backdrop-saturate-150 dark:bg-neutral-900/65">
      <CardContent className="flex h-full flex-col px-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-neutral-950 dark:text-neutral-50">Menejerlar bo'yicha bitimlar</h3>
            <p className="mt-1 text-[10px] font-bold uppercase tracking-[0.14em] text-neutral-500 dark:text-neutral-400">
              Menejerlar taqsimoti
            </p>
          </div>
          <div className="shrink-0 text-right">
            <div className="text-lg font-semibold leading-none text-neutral-950 dark:text-neutral-50">
              {managers.reduce((sum, manager) => sum + manager.dealCount, 0).toLocaleString('en-US')}
            </div>
            <div className="mt-1 text-[10px] text-neutral-500 dark:text-neutral-400">bitim</div>
          </div>
        </div>

        <div className="mt-5 min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
          {distribution.map((manager) => (
            <button
              className="group w-full text-left"
              key={manager.id}
              onClick={() => onClickManager(manager.id)}
              type="button"
            >
              <div className="mb-1.5 flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2">
                  <CircleUserRound className={cn('h-4 w-4 shrink-0', manager.iconColorClassName)} />
                  <span className="truncate text-sm font-semibold text-neutral-500 dark:text-neutral-400 transition group-hover:text-neutral-950 dark:hover:text-neutral-50">
                    {manager.name}
                  </span>
                </div>
                <span className="shrink-0 text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                  {formatCompactCurrency(manager.totalValueCents)}
                </span>
              </div>
              <div className="h-3 overflow-hidden rounded-sm bg-neutral-200/60 dark:bg-neutral-800/60 dark:bg-neutral-50/[0.06]">
                <div
                  className={cn('h-full rounded-sm transition-all duration-500', manager.colorClassName)}
                  style={{ width: `${manager.widthPercent}%` }}
                />
              </div>
              <div className="mt-1 flex items-center gap-1 text-[10px] text-neutral-500 dark:text-neutral-400">
                <BadgeDollarSign className="h-3 w-3" />
                {manager.dealCount.toLocaleString('en-US')} ta ochiq bitim
              </div>
            </button>
          ))}

          {distribution.length === 0 ? (
            <div className="flex h-40 items-center justify-center text-sm text-neutral-500 dark:text-neutral-400">
              Faol menejerlar topilmadi.
            </div>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}

function buildDistribution(managers: ManagerStats[]): ManagerDistributionItem[] {
  const sortedManagers = [...managers]
    .sort((left, right) => right.totalValueCents - left.totalValueCents || right.dealCount - left.dealCount)
    .slice(0, managerColors.length)
  const maxValue = Math.max(...sortedManagers.map((manager) => manager.totalValueCents), 0)
  const maxDealCount = Math.max(...sortedManagers.map((manager) => manager.dealCount), 0)

  return sortedManagers.map((manager, index) => {
    const colors = managerColors[index % managerColors.length]
    const valueWidth = maxValue > 0 ? (manager.totalValueCents / maxValue) * 100 : 0
    const countWidth = maxDealCount > 0 ? (manager.dealCount / maxDealCount) * 100 : 0
    const widthPercent = Math.max(5, valueWidth || countWidth)

    return {
      id: manager.id,
      name: manager.name || "Noma'lum",
      dealCount: manager.dealCount,
      totalValueCents: manager.totalValueCents,
      widthPercent: Math.min(100, widthPercent),
      colorClassName: colors.bar,
      iconColorClassName: colors.icon,
    }
  })
}

function formatCompactCurrency(valueCents: number): string {
  return new Intl.NumberFormat('en-US', {
    currency: 'USD',
    maximumFractionDigits: 1,
    notation: 'compact',
    style: 'currency',
  }).format(valueCents / 100)
}
