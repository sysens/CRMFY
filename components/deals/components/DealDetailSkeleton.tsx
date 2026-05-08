/**
 * Deal Detail Skeleton Component
 * 
 * Bitim detallari yuklanayotganda ko'rsatiladigan skeleton
 */

'use client'

import { Skeleton } from '@/components/ui/skeleton'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { LOADING_DEAL } from '../constants'

interface DealDetailSkeletonProps {
  onClose: () => void
}

export function DealDetailSkeleton({ onClose }: DealDetailSkeletonProps) {
  return (
    <Dialog open onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="flex h-[90vh] max-h-[90vh] max-w-[45rem] flex-col overflow-hidden p-0"
        role="status"
        aria-busy="true"
        aria-live="polite"
        aria-label={LOADING_DEAL}
      >
        <div className="border-b border-border/60 bg-neutral-50/85 dark:bg-neutral-900/65 px-5 py-4">
          <div className="flex items-start gap-3">
            <Skeleton className="h-10 w-10 rounded-xl" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3 w-28" />
              <div className="flex items-center gap-2">
                <Skeleton className="h-7 w-48 rounded-xl" />
                <Skeleton className="h-8 w-8 rounded-full" />
              </div>
              <div className="flex items-center gap-2">
                <Skeleton className="h-6 w-28 rounded-full" />
                <Skeleton className="h-3 w-3" />
                <Skeleton className="h-6 w-20 rounded-full" />
              </div>
            </div>
            <Skeleton className="h-8 w-8 rounded-full" />
          </div>
        </div>

        <div className="border-b border-border/60 px-5 py-3">
          <div className="flex w-fit items-center gap-2 rounded-full bg-neutral-200/30 dark:bg-neutral-800/30 p-1">
            <Skeleton className="h-8 w-24 rounded-full" />
            <Skeleton className="h-8 w-24 rounded-full" />
            <Skeleton className="h-8 w-20 rounded-full" />
            <Skeleton className="h-8 w-20 rounded-full" />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          <div className="space-y-5">
            <div className="rounded-2xl border border-border/70">
              <div className="space-y-2 border-b border-border/60 p-6">
                <Skeleton className="h-5 w-36" />
                <Skeleton className="h-4 w-56" />
              </div>
              <div className="space-y-4 p-6">
                <div className="rounded-xl border border-border/60 p-4">
                  <Skeleton className="mb-2 h-3 w-16" />
                  <Skeleton className="h-9 w-40" />
                </div>
                <Skeleton className="h-16 w-full rounded-xl" />
                <Skeleton className="h-16 w-full rounded-xl" />
              </div>
            </div>

            <div className="rounded-2xl border border-border/70">
              <div className="space-y-2 border-b border-border/60 p-6">
                <Skeleton className="h-5 w-24" />
                <Skeleton className="h-4 w-64" />
              </div>
              <div className="space-y-4 p-6">
                <div className="rounded-xl border border-border/60 p-4">
                  <Skeleton className="mb-3 h-4 w-40" />
                  <Skeleton className="h-28 w-full rounded-xl" />
                </div>
                <Skeleton className="h-20 w-full rounded-xl" />
                <Skeleton className="h-16 w-full rounded-xl" />
              </div>
            </div>

            <div className="rounded-2xl border border-border/70 p-6">
              <Skeleton className="mb-3 h-5 w-32" />
              <div className="grid gap-4 md:grid-cols-2">
                <Skeleton className="h-20 w-full rounded-xl" />
                <Skeleton className="h-20 w-full rounded-xl" />
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
