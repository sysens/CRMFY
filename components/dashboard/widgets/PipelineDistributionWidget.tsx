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
    <Card className="flex h-full min-h-[220px] flex-col border-border bg-card shadow-sm transition-all duration-200 hover:shadow-md sm:min-h-[240px]">
      <CardContent className="flex h-full flex-col p-3 sm:p-4">
        <h3 className="mb-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground sm:text-xs">
          Voronkalar bo'yicha taqsimot
        </h3>
        <div className="relative h-[170px] flex-1 sm:h-[190px]">
          <SourcesChart data={data} />
        </div>
      </CardContent>
    </Card>
  )
}
