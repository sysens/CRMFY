/**
 * Deal Detail Footer Component
 * 
 * Bitim detallari modal footer qismi
 */

'use client'

import { Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { TimedUndoAction } from '@/components/ui/shimmer-button'
import { LABEL_CLOSE } from '../constants'

interface DealDetailFooterProps {
  onClose: () => void
  canDelete: boolean
  deleting: boolean
  onDelete: () => void
}

export function DealDetailFooter({ onClose, canDelete, deleting, onDelete }: DealDetailFooterProps) {
  return (
    <div className="flex items-center justify-between border-t border-neutral-200/70 bg-neutral-50/86 px-6 py-3 backdrop-blur-xl dark:border-neutral-800/80 dark:bg-neutral-950/86">
      <div>
        {canDelete && (
          <TimedUndoAction
            disabled={deleting}
            deleteLabel="Bitimni o'chirish"
            icon={<Trash2 className="h-4 w-4" />}
            onConfirm={onDelete}
          />
        )}
      </div>
      <Button variant="outline" onClick={onClose} className="rounded-xl border-neutral-200/70 bg-neutral-50/70 dark:border-neutral-800 dark:bg-neutral-900/70">
        {LABEL_CLOSE}
      </Button>
    </div>
  )
}
