/**
 * Deal Detail Header Component
 * 
 * Bitim detallari modal header qismi
 */

'use client'

import { X, Edit2, DollarSign, ArrowRight, Loader2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import type { Deal, DealEditForm, Stage } from '../types'
import { LABEL_CLOSE } from '../constants'

interface DealDetailHeaderProps {
  deal: Deal
  isEditing: boolean
  editForm: DealEditForm
  stages: Stage[]
  saving: boolean
  onEditFormChange: (form: Partial<DealEditForm>) => void
  onToggleEdit: () => void
  onSave: () => void
  onClose: () => void
}

export function DealDetailHeader({
  deal,
  isEditing,
  editForm,
  stages,
  saving,
  onEditFormChange,
  onToggleEdit,
  onSave,
  onClose,
}: DealDetailHeaderProps) {
  return (
    <div className="border-b border-border/60 bg-neutral-50/85 dark:bg-neutral-900/65 px-5 py-4">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-500/10 text-orange-500">
          <DollarSign size={20} aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-neutral-500 dark:text-neutral-400">
                Bitim tafsilotlari
              </p>
              <div className="flex min-w-0 items-center gap-1.5">
                {isEditing ? (
                  <Input
                    value={editForm.title}
                    onChange={(e) => onEditFormChange({ title: e.target.value })}
                    className="h-8 min-w-0 max-w-[22rem] rounded-xl border-border/70 bg-neutral-50 dark:bg-neutral-950 py-0 font-semibold"
                    disabled={saving}
                    aria-label="Bitim sarlavhasi"
                    autoFocus
                  />
                ) : (
                  <h2
                    id="deal-detail-title"
                    className="truncate text-xl font-bold leading-tight text-neutral-950 dark:text-neutral-50"
                  >
                    {deal.title}
                  </h2>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={isEditing ? onSave : onToggleEdit}
                  disabled={saving}
                  className="h-8 w-8 shrink-0 rounded-full text-neutral-500 dark:text-neutral-400 hover:text-orange-500 disabled:opacity-50"
                  aria-label={isEditing ? 'Saqlash' : 'Tahrirlash'}
                >
                  {isEditing && saving ? (
                    <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <Edit2 size={15} aria-hidden="true" />
                  )}
                </Button>
              </div>
            </div>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onClose}
              className="h-8 w-8 shrink-0 rounded-full text-neutral-500 dark:text-neutral-400 transition-colors hover:text-neutral-950 dark:hover:text-neutral-50"
              aria-label={LABEL_CLOSE}
            >
              <X size={18} aria-hidden="true" />
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Badge
              variant="outline"
              className="rounded-full px-2 py-0.5 text-[10px] uppercase font-semibold"
            >
              {deal.pipeline?.name}
            </Badge>
            <ArrowRight size={11} className="text-neutral-500 dark:text-neutral-400" aria-hidden="true" />
            {isEditing ? (
              <Select
                value={editForm.stageId}
                onValueChange={(value) => onEditFormChange({ stageId: value })}
              >
                <SelectTrigger
                  className="h-7 min-w-[120px] rounded-full border-border/70 bg-neutral-50 dark:bg-neutral-950 px-3 text-[10px] font-semibold uppercase shadow-none"
                  aria-label="Bosqich"
                  disabled={saving}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {stages.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Badge
                className={cn(
                  'rounded-full px-2 py-0.5 text-[10px] uppercase font-semibold',
                  deal.stage?.color || 'bg-neutral-200 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400'
                )}
              >
                {deal.stage?.name}
              </Badge>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
