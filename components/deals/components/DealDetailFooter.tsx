/**
 * Deal Detail Footer Component
 * 
 * Bitim detallari modal footer qismi
 */

'use client'

import { Button } from '@/components/ui/button'
import { LABEL_CLOSE } from '../constants'

interface DealDetailFooterProps {
  onClose: () => void
}

export function DealDetailFooter({ onClose }: DealDetailFooterProps) {
  return (
    <div className="px-6 py-4 border-t border-border bg-muted/30 flex justify-end">
      <Button variant="outline" onClick={onClose}>
        {LABEL_CLOSE}
      </Button>
    </div>
  )
}
