/**
 * Deal People Section Component
 * 
 * Bitim bilan bog'liq shaxslar bo'limi
 */

'use client'

import { User } from 'lucide-react'
import type { Deal } from '../types'
import { getInitials } from '../utils/formatters'
import { RandevuPdfUpload } from '@/components/shared/RandevuPdfUpload'
import { 
  LABEL_PEOPLE, 
  LABEL_CONTACT, 
  LABEL_OWNER,
  DEFAULT_CONTACT_NAME,
  DEFAULT_OWNER_TEXT,
  DEFAULT_CONTACT_INITIAL
} from '../constants'

interface DealPeopleSectionProps {
  deal: Deal
}

export function DealPeopleSection({ deal }: DealPeopleSectionProps) {
  return (
    <div className="space-y-4">
      <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest">
        {LABEL_PEOPLE}
      </h3>
      <div className="space-y-3">
        {/* Randevu PDF Upload */}
        <RandevuPdfUpload variant="full" />
        
        {deal.contact && (
          <div className="p-3 bg-primary/5 border border-primary/10 rounded-lg">
            <p className="text-[10px] text-primary uppercase font-bold mb-2">
              {LABEL_CONTACT}
            </p>
            <div className="flex items-center gap-3">
              <div 
                className="w-8 h-8 rounded-full bg-primary flex items-center justify-center text-primary-foreground text-xs font-bold"
                aria-hidden="true"
              >
                {getInitials(deal.contact.name, DEFAULT_CONTACT_INITIAL)}
              </div>
              <div>
                <p className="text-sm font-bold text-foreground">
                  {deal.contact.name || DEFAULT_CONTACT_NAME}
                </p>
                {deal.contact.email && (
                  <p className="text-xs text-muted-foreground">{deal.contact.email}</p>
                )}
              </div>
            </div>
          </div>
        )}
        <div className="flex items-start gap-3">
          <User size={18} className="text-muted-foreground mt-0.5" aria-hidden="true" />
          <div>
            <p className="text-xs text-muted-foreground">{LABEL_OWNER}</p>
            <p className="text-sm font-medium text-foreground">
              {deal.owner?.name || deal.owner?.email || DEFAULT_OWNER_TEXT}
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
