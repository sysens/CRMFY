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
  { bar: 'bg-zinc-900 dark:bg-white', icon: 'text-zinc-900 dark:text-zinc-200' },
  { bar: 'bg-orange-500', icon: 'text-orange-400' },
  { bar: 'bg-sky-500', icon: 'text-sky-400' },
  { bar: 'bg-cyan-700', icon: 'text-cyan-500' },
  { bar: 'bg-zinc-300', icon: 'text-zinc-400' },
  { bar: 'bg-zinc-600', icon: 'text-zinc-500' },
] as const

export function ManagerPerformanceWidget({ managers, onClickManager }: ManagerPerformanceWidgetProps) {
  const distribution = React.useMemo(() => buildDistribution(managers), [managers])

  return (
    <Card className="h-full min-h-[320px] overflow-hidden border-border/70 bg-card/70 font-mono text-card-foreground shadow-lg backdrop-blur-2xl backdrop-saturate-150 dark:bg-[#171717]/65">
      <CardContent className="flex h-full flex-col p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-foreground">Menejerlar bo'yicha bitimlar</h3>
            <p className="mt-1 text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
              Platform distribution
            </p>
          </div>
          <div className="shrink-0 text-right">
            <div className="text-lg font-semibold leading-none text-foreground">
              {managers.reduce((sum, manager) => sum + manager.dealCount, 0).toLocaleString('en-US')}
            </div>
            <div className="mt-1 text-[10px] text-muted-foreground">bitim</div>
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
                  <span className="truncate text-sm font-semibold text-muted-foreground transition group-hover:text-foreground">
                    {manager.name}
                  </span>
                </div>
                <span className="shrink-0 text-[11px] font-semibold text-muted-foreground">
                  {formatCompactCurrency(manager.totalValueCents)}
                </span>
              </div>
              <div className="h-3 overflow-hidden rounded-sm bg-muted/60 dark:bg-white/[0.06]">
                <div
                  className={cn('h-full rounded-sm transition-all duration-500', manager.colorClassName)}
                  style={{ width: `${manager.widthPercent}%` }}
                />
              </div>
              <div className="mt-1 flex items-center gap-1 text-[10px] text-muted-foreground">
                <BadgeDollarSign className="h-3 w-3" />
                {manager.dealCount.toLocaleString('en-US')} ta ochiq bitim
              </div>
            </button>
          ))}

          {distribution.length === 0 ? (
            <div className="flex h-40 items-center justify-center text-sm text-muted-foreground">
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
