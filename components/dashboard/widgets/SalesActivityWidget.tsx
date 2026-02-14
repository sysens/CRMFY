'use client'

import React from 'react'
import dynamic from 'next/dynamic'
import { Loader2 } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { ForecastPoint } from '../types'

const ForecastChart = dynamic(
  () => import('@/components/DashboardCharts').then(m => m.ForecastChart),
  {
    ssr: false,
    loading: () => <div className="h-[200px] flex items-center justify-center"><Loader2 className="animate-spin text-muted-foreground" /></div>
  }
)

interface SalesActivityWidgetProps {
  forecast: ForecastPoint[]
  totalDealsValue: number
}

export function SalesActivityWidget({ forecast, totalDealsValue }: SalesActivityWidgetProps) {
  return (
    <Card className="border-border bg-card shadow-sm hover:shadow-md transition-all duration-200 h-full">
      <CardContent className="p-4 sm:p-6">
        <div className="flex flex-col sm:flex-row justify-between items-start gap-2 mb-4 sm:mb-6">
          <div>
            <h3 className="text-base sm:text-lg font-black text-foreground tracking-tight">
              Bitimlar faolligi
            </h3>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Oxirgi 7 kun ichida bitimlar yaratish tendentsiyasi
            </p>
          </div>
          <div className="text-left sm:text-right">
            <span className="text-xl sm:text-2xl font-black text-primary tracking-tighter">
              ${(totalDealsValue / 100).toLocaleString()}
            </span>
            <div className="text-[9px] sm:text-[10px] font-bold text-muted-foreground uppercase tracking-widest">
              jami voronka
            </div>
          </div>
        </div>
        <div className="h-[180px] sm:h-[220px] w-full">
          <ForecastChart data={forecast} />
        </div>
      </CardContent>
    </Card>
  )
}
