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
    <div className="px-6 py-4 border-t border-border bg-muted/30 flex items-center justify-between">
      <div>
        {canDelete && (
          <Button
            variant="destructive"
            onClick={onDelete}
            disabled={deleting}
            className="gap-2"
          >
            {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
            Bitimni o'chirish
          </Button>
        )}
      </div>
      <Button variant="outline" onClick={onClose}>
        {LABEL_CLOSE}
      </Button>
    </div>
  )
}
