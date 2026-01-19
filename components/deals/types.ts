export interface Deal {
  id: string
  dealId: string
  title: string
  value: number
  currency: string
  date: string
  tags?: { label: string; color: string }[]
  status?: { label: string; color: string; dotColor?: string }
  overdueDays?: number
  overdueTaskCount?: number
}

export interface DealColumn {
  id: string
  title: string
  borderClass: string
  color?: string
  stageType?: 'normal' | 'won' | 'lost'
  deals: Deal[]
  hasQuickAdd?: boolean
}
