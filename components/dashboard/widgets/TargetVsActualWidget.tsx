'use client'

import React from 'react'
import { TargetVsActualCard } from '@/components/DashboardWidgets'
import { TargetStats } from '../types'

interface TargetVsActualWidgetProps {
  stats: TargetStats | null
}

export function TargetVsActualWidget({ stats }: TargetVsActualWidgetProps) {
  return (
    <TargetVsActualCard stats={stats} />
  )
}
