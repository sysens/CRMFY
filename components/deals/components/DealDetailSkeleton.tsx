/**
 * Deal Detail Skeleton Component
 * 
 * Bitim detallari yuklanayotganda ko'rsatiladigan skeleton
 */

'use client'

import { Loader2 } from 'lucide-react'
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
        className="max-w-md rounded-3xl border-border/70 p-12 shadow-xl"
        role="status"
        aria-busy="true"
        aria-live="polite"
        aria-label={LOADING_DEAL}
      >
        <Loader2 className="animate-spin text-primary mb-4" size={32} aria-hidden="true" />
        <p className="text-center font-medium text-muted-foreground">{LOADING_DEAL}</p>
      </DialogContent>
    </Dialog>
  )
}
