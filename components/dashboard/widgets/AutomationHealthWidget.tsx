'use client'

import React from 'react'
import { AlertCircle } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { ErrorStats } from '../types'

interface AutomationHealthWidgetProps {
  errorStats: ErrorStats | null
}

export function AutomationHealthWidget({ errorStats }: AutomationHealthWidgetProps) {
  const errorCount = errorStats?.count ?? 0
  const recentErrors = errorStats?.recentErrors ?? []

  return (
    <Card className="h-full border-border bg-neutral-50 dark:bg-neutral-900 shadow-sm hover:shadow-md transition-all duration-200">
      <CardContent className="p-6">
        <div className="flex justify-between items-center mb-4">
          <div className="flex items-center gap-2 text-neutral-500 dark:text-neutral-400">
            <AlertCircle size={18} />
            <h3 className="font-bold text-xs uppercase tracking-wider">Avtomatizatsiya holati</h3>
          </div>
          {errorCount > 0 ? (
            <span className="text-[10px] font-bold bg-destructive/10 text-destructive px-2 py-0.5 rounded-full uppercase animate-pulse">
              {errorCount} xatoliklar
            </span>
          ) : (
            <span className="text-[10px] font-bold bg-green-500/10 text-green-500 px-2 py-0.5 rounded-full uppercase">
              Sog'lom
            </span>
          )}
        </div>
        <div className="space-y-2">
          {recentErrors.map((error, index) => (
            <div key={error?.id ?? `automation-error-${index}`} className="flex items-start gap-2 p-2 rounded-lg bg-secondary/30 text-[11px]">
              <span className="font-bold uppercase text-orange-500 min-w-[60px]">{error?.provider ?? 'Noma\'lum'}</span>
              <span className="text-neutral-500 dark:text-neutral-400 line-clamp-1 flex-1">{error?.message ?? ''}</span>
            </div>
          ))}
          {recentErrors.length === 0 && (
            <div className="text-sm text-neutral-500 dark:text-neutral-400 text-center py-4 italic">Yaqinda avtomatizatsiya xatoliklari kuzatilmadi</div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
