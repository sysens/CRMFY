'use client'

import React from 'react'
import { TopDealsCard } from '@/components/DashboardWidgets'
import { TopDeal } from '../types'

interface TopDealsWidgetProps {
  deals: TopDeal[]
  onClickDeal: (id: string) => void
}

export function TopDealsWidget({ deals, onClickDeal }: TopDealsWidgetProps) {
  return (
    <TopDealsCard
      deals={deals}
      onClickDeal={onClickDeal}
    />
  )
}
