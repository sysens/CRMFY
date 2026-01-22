'use client'

import React from 'react'
import dynamic from 'next/dynamic'
import { Loader2 } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'

const SourcesChart = dynamic(
  () => import('@/components/DashboardCharts').then(m => m.SourcesChart),
  {
    ssr: false,
    loading: () => <div className="h-[200px] flex items-center justify-center"><Loader2 className="animate-spin text-muted-foreground" /></div>
  }
)

interface ChartData {
  name: string
  value: number
  fill: string
}

interface PipelineDistributionWidgetProps {
  data: ChartData[]
}

export function PipelineDistributionWidget({ data }: PipelineDistributionWidgetProps) {
  return (
    <Card className="h-full border-border bg-card shadow-sm hover:shadow-md transition-all duration-200 flex flex-col min-h-[260px] sm:min-h-[300px]">
      <CardContent className="p-3 sm:p-5 h-full flex flex-col">
        <h3 className="text-[10px] sm:text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3 sm:mb-4">
          Voronkalar bo'yicha taqsimot
        </h3>
        <div className="flex-1 relative h-[200px] sm:h-[240px]">
          <SourcesChart data={data} />
        </div>
      </CardContent>
    </Card>
  )
}
