'use client'

import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { STAGE_TYPE_OPTIONS } from './types'
import type { StageRow, StageType } from './types'

interface EditStageDialogProps {
  stage: StageRow | null
  onClose: () => void
  name: string
  onNameChange: (v: string) => void
  color: string
  onColorChange: (v: string) => void
  stageType: StageType
  onStageTypeChange: (v: StageType) => void
  order: number
  onOrderChange: (v: number) => void
  orderLocked: boolean
  onSave: () => void
  saving: boolean
}

export function EditStageDialog({
  stage,
  onClose,
  name,
  onNameChange,
  color,
  onColorChange,
  stageType,
  onStageTypeChange,
  order,
  onOrderChange,
  orderLocked,
  onSave,
  saving,
}: EditStageDialogProps) {
  if (!stage) return null

  return (
    <Dialog open={!!stage} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Bosqichni tahrirlash</DialogTitle>
        </DialogHeader>
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            onSave()
          }}
        >
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="edit-stage-pipeline">Voronka</Label>
              <Input id="edit-stage-pipeline" value={stage.pipelineName} disabled className="bg-neutral-200 dark:bg-neutral-800" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-stage-name">Bosqich nomi</Label>
              <Input id="edit-stage-name" required value={name} onChange={(e) => onNameChange(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-stage-color">Rang</Label>
              <div className="flex items-center gap-2">
                <input
                  id="edit-stage-color"
                  type="color"
                  value={color}
                  onChange={(e) => onColorChange(e.target.value)}
                  className="h-10 w-14 rounded border border-border bg-neutral-50 dark:bg-neutral-950 cursor-pointer"
                />
                <Input aria-label="Rang kodi" value={color} onChange={(e) => onColorChange(e.target.value)} className="font-mono w-24" />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-stage-type">Kategoriya</Label>
              <Select value={stageType} onValueChange={(v) => onStageTypeChange(v as StageType)}>
                <SelectTrigger id="edit-stage-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STAGE_TYPE_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {orderLocked ? null : (
              <div className="space-y-2">
                <Label htmlFor="edit-stage-order">Tartib</Label>
                <Input id="edit-stage-order" type="number" min={1} value={order} onChange={(e) => onOrderChange(Number(e.target.value) || 0)} />
              </div>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Bekor
            </Button>
            <Button type="submit" disabled={saving || !name.trim()}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              <span className="ml-2">Saqlash</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
