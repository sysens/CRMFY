'use client'

import { useMemo } from 'react'
import { Progress } from '@/components/ui/progress'
import { cn } from '@/lib/utils'

export type StudentCountTier = 'trivial' | 'easy' | 'moderate' | 'complex'

const TIER_LABELS: Record<StudentCountTier, string> = {
  trivial: "Kam",
  easy: "O'rtacha",
  moderate: "Yaxshi",
  complex: "Ko'p",
}

const TIER_COLORS: Record<StudentCountTier, string> = {
  trivial: 'bg-cyan-500',
  easy: 'bg-blue-500',
  moderate: 'bg-orange-500',
  complex: 'bg-red-500',
}

function getTier(count: number): StudentCountTier {
  if (count <= 2) return 'trivial'
  if (count <= 5) return 'easy'
  if (count <= 10) return 'moderate'
  return 'complex'
}

export interface StudentCountBarProps {
  count: number
  maxCount: number
  className?: string
}

export function StudentCountBar({ count, maxCount, className }: StudentCountBarProps) {
  const tier = useMemo(() => getTier(count), [count])
  const percent = maxCount > 0 ? Math.min(100, (count / maxCount) * 100) : 0
  const label = count === 0 ? "Yo'q" : TIER_LABELS[tier]
  const barColor = TIER_COLORS[tier]

  return (
    <div className={cn('flex flex-col gap-1 min-w-[120px]', className)}>
      <div className="flex justify-between items-baseline text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-medium tabular-nums">{count}</span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
        <div
          className={cn('h-full rounded-full transition-all', barColor)}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  )
}
