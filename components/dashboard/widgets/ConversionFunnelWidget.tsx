'use client'

import React from 'react'
import dynamic from 'next/dynamic'
import { Loader2 } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'

const FunnelChart = dynamic(
  () => import('@/components/DashboardCharts').then(m => m.FunnelChart),
  {
    ssr: false,
    loading: () => <div className="h-[200px] flex items-center justify-center"><Loader2 className="animate-spin text-muted-foreground" /></div>
  }
)

interface FunnelData {
  stageId: string
  stageName: string
  count: number
  stageColor: string
  conversionRate?: number
  dropOffRate?: number
}

interface ConversionFunnelWidgetProps {
  data: FunnelData[]
  onClickStage: (stageId: string) => void
}

export function ConversionFunnelWidget({ data, onClickStage }: ConversionFunnelWidgetProps) {
  return (
    <Card className="h-full border-border bg-card shadow-sm hover:shadow-md transition-all duration-200 min-h-[280px] sm:min-h-[320px]">
      <CardContent className="p-3 sm:p-5 flex flex-col h-full">
        <h3 className="text-[10px] sm:text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3 sm:mb-4">
          Konversiya voronkasi
        </h3>
        <div className="flex-1 min-h-0">
          <FunnelChart
            data={data}
            onClickStage={(stageId) => onClickStage(stageId)}
          />
        </div>
      </CardContent>
    </Card>
  )
}
