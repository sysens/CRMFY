'use client'

import React from 'react'
import { RecentActivityCard } from '@/components/DashboardWidgets'
import { RecentActivity } from '../types'

interface RecentActivityWidgetProps {
  activities: RecentActivity[]
}

export function RecentActivityWidget({ activities }: RecentActivityWidgetProps) {
  const formattedActivities = activities.map(a => ({
    ...a,
    createdAt: a.createdAt instanceof Date ? a.createdAt.toISOString() : String(a.createdAt)
  }))
  return (
    <RecentActivityCard activities={formattedActivities} />
  )
}
