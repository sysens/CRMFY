'use client'

import React from 'react'
import { ManagerListCard } from '@/components/DashboardWidgets'
import { ManagerStats } from '../types'

interface ManagerPerformanceWidgetProps {
  managers: ManagerStats[]
  onClickManager: (ownerId: string) => void
}

export function ManagerPerformanceWidget({ managers, onClickManager }: ManagerPerformanceWidgetProps) {
  return (
    <ManagerListCard
      managers={managers}
      onClickManager={onClickManager}
    />
  )
}
