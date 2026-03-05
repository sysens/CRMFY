/**
 * Deal Info Section Component
 * 
 * Bitim ma'lumotlari bo'limi
 */

'use client'

import { Calendar, Tag } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import type { Deal, DealEditForm } from '../types'
import { formatDate, formatCurrency } from '../utils/formatters'
import { currencyToSelectValue } from '@/lib/currency'
import { 
  LABEL_DEAL_INFO, 
  LABEL_VALUE, 
  LABEL_CREATED_DATE, 
  LABEL_STATUS 
} from '../constants'

interface DealInfoSectionProps {
  deal: Deal
  isEditing: boolean
  editForm: DealEditForm
  onEditFormChange: (form: Partial<DealEditForm>) => void
}

export function DealInfoSection({
  deal,
  isEditing,
  editForm,
  onEditFormChange,
}: DealInfoSectionProps) {
  return (
    <div className="space-y-4">
      <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest">
        {LABEL_DEAL_INFO}
      </h3>
      <div className="space-y-3">
        <div className="p-3 bg-muted/30 rounded-lg border border-border">
          <p className="text-[10px] text-muted-foreground uppercase font-bold mb-1">
            {LABEL_VALUE}
          </p>
          {isEditing ? (
            <div className="relative">
              <span className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground text-xs">
                {currencyToSelectValue(deal.currency)}
              </span>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={editForm.value}
                onChange={(e) => onEditFormChange({ value: e.target.value })}
                className="h-8 pl-12 font-bold"
                aria-label={LABEL_VALUE}
              />
            </div>
          ) : (
            <p className="text-xl font-black text-foreground">
              {formatCurrency(deal.valueCents, deal.currency)}
            </p>
          )}
        </div>
        <div className="flex items-start gap-3">
          <Calendar size={18} className="text-muted-foreground mt-0.5" aria-hidden="true" />
          <div>
            <p className="text-xs text-muted-foreground">{LABEL_CREATED_DATE}</p>
            <p className="text-sm font-medium text-foreground">
              {formatDate(deal.createdAt)}
            </p>
          </div>
        </div>
        <div className="flex items-start gap-3">
          <Tag size={18} className="text-muted-foreground mt-0.5" aria-hidden="true" />
          <div>
            <p className="text-xs text-muted-foreground">{LABEL_STATUS}</p>
            <Badge variant="outline" className="capitalize mt-1">
              {typeof deal.status === 'string' ? deal.status : deal.status.label}
            </Badge>
          </div>
        </div>
      </div>
    </div>
  )
}
