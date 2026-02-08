'use client'

import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

export interface AdmissionStatusBadgeProps {
  isActive: boolean
  className?: string
}

export function AdmissionStatusBadge({ isActive, className }: AdmissionStatusBadgeProps) {
  return (
    <Badge
      variant={isActive ? 'default' : 'secondary'}
      className={cn(
        isActive && 'bg-emerald-600 hover:bg-emerald-700 text-white border-0',
        className
      )}
    >
      {isActive ? 'Ochiq' : 'Yopiq'}
    </Badge>
  )
}
