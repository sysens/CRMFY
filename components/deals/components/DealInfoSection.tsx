/**
 * Deal Info Section Component
 * 
 * Bitim ma'lumotlari bo'limi
 */

'use client'

import { Calendar, Tag } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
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
    <Card className="gap-0 rounded-2xl border-border/70 shadow-sm">
      <CardHeader className="border-b border-border/60">
        <CardTitle className="text-base">{LABEL_DEAL_INFO}</CardTitle>
        <CardDescription>Bitim qiymati, sanasi va joriy holati.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 pt-6">
        <div className="rounded-xl border border-border/60 bg-muted/20 p-4">
          <p className="mb-1 text-[10px] font-bold uppercase text-muted-foreground">
            {LABEL_VALUE}
          </p>
          {isEditing ? (
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                {currencyToSelectValue(deal.currency)}
              </span>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={editForm.value}
                onChange={(e) => onEditFormChange({ value: e.target.value })}
                className="h-10 rounded-xl border-border/70 bg-background pl-14 text-base font-semibold"
                aria-label={LABEL_VALUE}
              />
            </div>
          ) : (
            <p className="text-2xl font-semibold tracking-tight text-foreground">
              {formatCurrency(deal.valueCents, deal.currency)}
            </p>
          )}
        </div>
        <div className="flex items-start gap-3 rounded-xl border border-border/60 bg-background/70 p-3">
          <Calendar size={18} className="mt-0.5 text-muted-foreground" aria-hidden="true" />
          <div>
            <p className="text-xs text-muted-foreground">{LABEL_CREATED_DATE}</p>
            <p className="text-sm font-medium text-foreground">
              {formatDate(deal.createdAt)}
            </p>
          </div>
        </div>
        <div className="flex items-start gap-3 rounded-xl border border-border/60 bg-background/70 p-3">
          <Tag size={18} className="mt-0.5 text-muted-foreground" aria-hidden="true" />
          <div>
            <p className="text-xs text-muted-foreground">{LABEL_STATUS}</p>
            <Badge variant="outline" className="mt-1 rounded-full capitalize">
              {typeof deal.status === 'string' ? deal.status : deal.status.label}
            </Badge>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
