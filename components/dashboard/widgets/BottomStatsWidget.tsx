'use client'

import React from 'react'
import { Briefcase, AlertCircle, RefreshCw, Target } from 'lucide-react'
import { SimpleStatCard } from '@/components/DashboardWidgets'
import { TaskStats } from '../types'

interface BottomStatsWidgetProps {
  winRate: number
  tasks: TaskStats | null
}

export function BottomStatsWidget({ winRate, tasks }: BottomStatsWidgetProps) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
      <SimpleStatCard title="QABUL DARAJASI" value={`${Math.round(winRate ?? 0)}%`} icon={Target} />
      <SimpleStatCard title="MUDDATI O'TGAN" value={(tasks?.overdueCount ?? 0).toString()} icon={AlertCircle} />
      <SimpleStatCard title="BUGUN" value={(tasks?.todayCount ?? 0).toString()} icon={RefreshCw} />
      <SimpleStatCard title="KUTILMOQDA" value={(tasks?.totalPendingCount ?? 0).toString()} icon={Briefcase} />
    </div>
  )
}
