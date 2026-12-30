'use client'

import React from 'react'
import { BarChart3 } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { BranchStats } from '../types'
import { formatMoneyFromCents, useDashboardCurrency } from '../dashboard-currency'

interface BranchPerformanceWidgetProps {
  branches: BranchStats[]
  /** Server javobidagi valyuta */
  currency?: string
}

export function BranchPerformanceWidget({ branches, currency: responseCurrency }: BranchPerformanceWidgetProps) {
  const currency = useDashboardCurrency(responseCurrency)
  const branchWonValues = (branches ?? []).map(b => b?.wonValueCents ?? 0)
  const maxBranchWonValue = branchWonValues.length > 0 ? Math.max(...branchWonValues) : 1

  return (
    <Card className="h-full border-border bg-neutral-50 dark:bg-neutral-900 shadow-sm hover:shadow-md transition-all duration-200">
      <CardContent className="p-6">
        <div className="flex items-center gap-2 mb-4 text-neutral-500 dark:text-neutral-400">
          <BarChart3 size={18} />
          <h3 className="font-bold text-xs uppercase tracking-wider">Filiallar samaradorligi</h3>
        </div>
        <div className="max-h-72 space-y-4 overflow-y-auto pr-1">
          {(branches ?? []).map((branch, index) => {
            const wonValueCents = branch?.wonValueCents ?? 0
            const percentage = maxBranchWonValue > 0 ? (wonValueCents / maxBranchWonValue) * 100 : 0
            return (
              <div key={branch?.id ?? `branch-performance-${index}`} className="space-y-1">
                <div className="flex justify-between text-xs font-bold">
                  <span>{branch?.name ?? 'Noma\'lum'}</span>
                  <span className="text-orange-500">{formatMoneyFromCents(wonValueCents, currency)} yutildi</span>
                </div>
                <div className="w-full bg-secondary h-1.5 rounded-full overflow-hidden">
                  <div
                    className="bg-orange-500 h-full transition-all duration-500"
                    style={{ width: `${Math.min(100, percentage)}%` }}
                  />
                </div>
              </div>
            )
          })}
          {(!branches || branches.length === 0) && (
            <div className="text-sm text-neutral-500 dark:text-neutral-400 text-center py-4 italic">Filiallar topilmadi</div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
