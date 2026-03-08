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
    <div className="flex items-center justify-between border-b border-border/60 bg-card/95 px-6 py-5">
      <div className="flex items-center gap-4">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <DollarSign size={24} aria-hidden="true" />
        </div>
        <div className="space-y-2">
          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
              Bitim tafsilotlari
            </p>
          </div>
          <div className="flex items-center gap-2">
            {isEditing ? (
              <Input
                value={editForm.title}
                onChange={(e) => onEditFormChange({ title: e.target.value })}
                className="h-9 min-w-[260px] rounded-xl border-border/70 bg-background py-0 font-semibold"
                disabled={saving}
                aria-label="Bitim sarlavhasi"
                autoFocus
              />
            ) : (
              <h2 id="deal-detail-title" className="text-lg font-bold text-foreground">
                {deal.title}
              </h2>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={isEditing ? onSave : onToggleEdit}
              disabled={saving}
              className="h-9 w-9 rounded-full text-muted-foreground hover:text-primary disabled:opacity-50"
              aria-label={isEditing ? 'Saqlash' : 'Tahrirlash'}
            >
              {isEditing && saving ? (
                <Loader2 size={16} className="animate-spin" aria-hidden="true" />
              ) : (
                <Edit2 size={16} aria-hidden="true" />
              )}
            </Button>
          </div>
          <div className="mt-0.5 flex items-center gap-2">
            <Badge variant="outline" className="rounded-full text-[10px] uppercase font-semibold">
              {deal.pipeline?.name}
            </Badge>
            <ArrowRight size={12} className="text-muted-foreground" aria-hidden="true" />
            {isEditing ? (
              <Select
                value={editForm.stageId}
                onValueChange={(value) => onEditFormChange({ stageId: value })}
              >
                <SelectTrigger
                  className="h-8 min-w-[140px] rounded-full border-border/70 bg-background text-[10px] font-semibold uppercase shadow-none"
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
                  'rounded-full text-[10px] uppercase font-semibold',
                  deal.stage?.color || 'bg-muted text-muted-foreground'
                )}
              >
                {deal.stage?.name}
              </Badge>
            )}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onClose}
          className="ml-2 h-9 w-9 rounded-full text-muted-foreground transition-colors hover:text-foreground"
          aria-label={LABEL_CLOSE}
        >
          <X size={20} aria-hidden="true" />
        </Button>
      </div>
    </div>
  )
}
