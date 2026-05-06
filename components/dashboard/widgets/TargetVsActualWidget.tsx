'use client'

import React from 'react'
import { DashboardSalesTargetCard } from '@/components/dashboard/DashboardSalesTargetCard'
import { TargetStats } from '../types'

interface TargetVsActualWidgetProps {
  stats: TargetStats | null
}

export function TargetVsActualWidget({ stats }: TargetVsActualWidgetProps) {
  return (
    <DashboardSalesTargetCard stats={stats} />
  )
}
