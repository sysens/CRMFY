/**
 * Deal Info Section Component
 * 
 * Bitim ma'lumotlari bo'limi
 */

'use client'

import { Calendar, DollarSign, Tag } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { InlineEditField, InlineEditPanel } from '@/components/ui/inline-edit'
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
  const statusLabel = typeof deal.status === 'string' ? deal.status : deal.status.label

  return (
    <InlineEditPanel
      title={LABEL_DEAL_INFO}
      description="Bitim qiymati, sanasi va joriy holati."
    >
      <InlineEditField
        icon={<DollarSign size={19} aria-hidden="true" />}
        label={LABEL_VALUE}
        value={formatCurrency(deal.valueCents, deal.currency)}
        editing={isEditing}
        inputType="number"
        inputValue={editForm.value}
        inputPrefix={currencyToSelectValue(deal.currency)}
        min="0"
        step="0.01"
        onInputChange={(value) => onEditFormChange({ value })}
      />
      <InlineEditField
        icon={<Calendar size={19} aria-hidden="true" />}
        label={LABEL_CREATED_DATE}
        value={formatDate(deal.createdAt)}
        readOnly
      />
      <InlineEditField
        icon={<Tag size={19} aria-hidden="true" />}
        label={LABEL_STATUS}
        value={
          <Badge variant="outline" className="rounded-full border-border bg-neutral-200 dark:bg-neutral-800 px-2.5 py-0.5 text-neutral-950 dark:text-neutral-50 capitalize">
            {statusLabel}
          </Badge>
        }
        readOnly
      />
    </InlineEditPanel>
  )
}
