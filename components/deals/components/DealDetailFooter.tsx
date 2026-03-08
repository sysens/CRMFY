/**
 * Deal Detail Footer Component
 * 
 * Bitim detallari modal footer qismi
 */

'use client'

import { Loader2, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LABEL_CLOSE } from '../constants'

interface DealDetailFooterProps {
  onClose: () => void
  canDelete: boolean
  deleting: boolean
  onDelete: () => void
}

export function DealDetailFooter({ onClose, canDelete, deleting, onDelete }: DealDetailFooterProps) {
  return (
    <div className="flex items-center justify-between border-t border-border/60 bg-card/95 px-6 py-4">
      <div>
        {canDelete && (
          <Button
            variant="destructive"
            onClick={onDelete}
            disabled={deleting}
            className="gap-2 rounded-xl"
          >
            {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
            Bitimni o'chirish
          </Button>
        )}
      </div>
      <Button variant="outline" onClick={onClose} className="rounded-xl">
        {LABEL_CLOSE}
      </Button>
    </div>
  )
}
