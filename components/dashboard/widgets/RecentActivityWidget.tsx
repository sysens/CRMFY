'use client'

import React from 'react'
import { RecentActivityCard } from '@/components/DashboardWidgets'
import { RecentActivity } from '../types'

interface RecentActivityWidgetProps {
  activities: RecentActivity[]
}

export function RecentActivityWidget({ activities }: RecentActivityWidgetProps) {
  return (
    <RecentActivityCard activities={activities} />
  )
}
