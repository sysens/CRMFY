/**
 * Deal Detail Header Component
 * 
 * Bitim detallari modal header qismi
 */

'use client'

import { X, Edit2, DollarSign, ArrowRight, Loader2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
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
    <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-muted/30">
      <div className="flex items-center gap-4">
        <div className="w-12 h-12 rounded-lg bg-primary/10 flex items-center justify-center text-primary">
          <DollarSign size={24} aria-hidden="true" />
        </div>
        <div>
          <div className="flex items-center gap-2">
            {isEditing ? (
              <Input
                value={editForm.title}
                onChange={(e) => onEditFormChange({ title: e.target.value })}
                className="h-8 py-0 font-bold"
                disabled={saving}
                aria-label="Bitim sarlavhasi"
                autoFocus
              />
            ) : (
              <h2 id="deal-detail-title" className="text-lg font-bold text-foreground">
                {deal.title}
              </h2>
            )}
            <button
              onClick={isEditing ? onSave : onToggleEdit}
              disabled={saving}
              className="text-muted-foreground hover:text-primary transition-colors p-1 disabled:opacity-50"
              aria-label={isEditing ? 'Saqlash' : 'Tahrirlash'}
            >
              {isEditing && saving ? (
                <Loader2 size={16} className="animate-spin" aria-hidden="true" />
              ) : (
                <Edit2 size={16} aria-hidden="true" />
              )}
            </button>
          </div>
          <div className="flex items-center gap-2 mt-0.5">
            <Badge variant="outline" className="text-[10px] uppercase font-bold">
              {deal.pipeline?.name}
            </Badge>
            <ArrowRight size={12} className="text-muted-foreground" aria-hidden="true" />
            {isEditing ? (
              <select
                value={editForm.stageId}
                onChange={(e) => onEditFormChange({ stageId: e.target.value })}
                disabled={saving}
                className="text-[10px] uppercase font-bold border border-input rounded px-1 py-0.5 bg-background outline-none disabled:opacity-50"
                aria-label="Bosqich"
              >
                {stages.map((s) => (
                  <option key={s.id} value={s.id} className="bg-background">
                    {s.name}
                  </option>
                ))}
              </select>
            ) : (
              <Badge
                className={cn(
                  'text-[10px] uppercase font-bold',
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
        <button
          onClick={onClose}
          className="text-muted-foreground hover:text-foreground ml-2 transition-colors"
          aria-label={LABEL_CLOSE}
        >
          <X size={20} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
