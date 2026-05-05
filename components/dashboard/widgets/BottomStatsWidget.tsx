'use client'

import React from 'react'
import { Briefcase, AlertCircle, RefreshCw } from 'lucide-react'
import { SimpleStatCard } from '@/components/DashboardWidgets'
import { TaskStats } from '../types'

interface BottomStatsWidgetProps {
  tasks: TaskStats | null
}

export function BottomStatsWidget({ tasks }: BottomStatsWidgetProps) {
  return (
    <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
      <SimpleStatCard title="MUDDATI O'TGAN" value={(tasks?.overdueCount ?? 0).toString()} icon={AlertCircle} />
      <SimpleStatCard title="BUGUN" value={(tasks?.todayCount ?? 0).toString()} icon={RefreshCw} />
      <SimpleStatCard title="KUTILMOQDA" value={(tasks?.totalPendingCount ?? 0).toString()} icon={Briefcase} />
    </div>
  )
}
