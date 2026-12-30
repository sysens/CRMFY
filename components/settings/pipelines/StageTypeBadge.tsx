'use client'

import { Badge } from '@/components/ui/badge'
import type { StageType } from './types'

const config: Record<StageType, string> = {
  normal: 'border-orange-500/30 bg-orange-500/20 text-orange-700 dark:text-orange-400',
  won: 'bg-green-500/20 text-green-700 dark:text-green-400 border-green-500/30',
  lost: 'bg-red-500/20 text-red-600 dark:text-red-400 border-red-500/30',
}

const labels: Record<StageType, string> = {
  normal: 'Faol',
  won: 'Muvaffaqiyatli',
  lost: 'Muvaffaqiyatsiz',
}

export function StageTypeBadge({ stageType }: { stageType: StageType }) {
  return (
    <Badge variant="outline" className={`${config[stageType]} text-xs font-medium`}>
      {labels[stageType]}
    </Badge>
  )
}
