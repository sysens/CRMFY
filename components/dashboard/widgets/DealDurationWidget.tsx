'use client'

import React from 'react'
import { DealDurationCard } from '@/components/DashboardWidgets'

interface DealDurationWidgetProps {
  avgDays: number
}

export function DealDurationWidget({ avgDays }: DealDurationWidgetProps) {
  return (
    <DealDurationCard avgDays={avgDays} />
  )
}
