/**
 * Task Column Skeleton Component
 * 
 * Vazifalar yuklanayotganda ko'rsatiladigan skeleton loader
 */

'use client'

import { Skeleton } from '@/components/ui/skeleton'
import type { TaskView } from '../types'

export function TaskColumnSkeleton() {
  return (
    <div className="w-[300px] xl:w-[350px] flex flex-col h-full border-r border-border">
      {/* Header skeleton */}
      <div className="bg-neutral-200 dark:bg-neutral-800 p-3 border-t-[3px] border-border">
        <Skeleton className="h-3 w-32 mx-auto mb-2" />
        <Skeleton className="h-3 w-16 mx-auto" />
      </div>

      {/* Tasks skeleton */}
      <div className="flex-1 overflow-hidden px-2 py-3 space-y-3">
        {[1, 2, 3].map((i) => (
          <div key={i} className="bg-neutral-50 dark:bg-neutral-900 border border-border rounded-lg p-3 space-y-2">
            <div className="flex items-start justify-between">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-4 w-4 rounded" />
            </div>
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-4 w-3/4" />
            <div className="flex items-center gap-2 pt-2">
              <Skeleton className="h-6 w-6 rounded-full" />
              <Skeleton className="h-4 w-24" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export function TaskColumnsSkeletonLoader({ view }: { view: TaskView }) {
  const now = new Date()
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
  const columnCount = view === 'day' ? 4 : view === 'week' ? 7 : daysInMonth

  return (
    <div className="flex-1 overflow-x-auto bg-neutral-200/30 dark:bg-neutral-800/30">
      <div className="flex h-full min-w-max p-4 gap-4">
        {Array.from({ length: columnCount }).map((_, i) => (
          <TaskColumnSkeleton key={i} />
        ))}
      </div>
    </div>
  )
}
