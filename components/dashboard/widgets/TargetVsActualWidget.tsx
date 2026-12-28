'use client'

import React from 'react'
import { DashboardSalesTargetCard } from '@/components/dashboard/DashboardSalesTargetCard'
import { TargetStats } from '../types'

interface TargetVsActualWidgetProps {
  stats: TargetStats | null
  /** Server javobidagi valyuta (maqsadlar workspace asosiy valyutasida) */
  currency?: string
}

export function TargetVsActualWidget({ stats, currency }: TargetVsActualWidgetProps) {
  return (
    <DashboardSalesTargetCard stats={stats} currency={currency} />
  )
}
