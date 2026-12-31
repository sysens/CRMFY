'use client'

import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { STAGE_TYPE_OPTIONS } from './types'
import type { Pipeline, StageType } from './types'

interface AddStageDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  pipelines: Pipeline[]
  selectedPipelineId: string | null
  onSelectedPipelineIdChange: (id: string | null) => void
  name: string
  onNameChange: (v: string) => void
  color: string
  onColorChange: (v: string) => void
  stageType: StageType
  onStageTypeChange: (v: StageType) => void
  onSubmit: () => void
  saving: boolean
}

export function AddStageDialog({
  open,
  onOpenChange,
  pipelines,
  selectedPipelineId,
  onSelectedPipelineIdChange,
  name,
  onNameChange,
  color,
  onColorChange,
  stageType,
  onStageTypeChange,
  onSubmit,
  saving,
}: AddStageDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Yangi bosqich</DialogTitle>
        </DialogHeader>
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            onSubmit()
          }}
        >
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="new-stage-pipeline">Voronka</Label>
              <Select value={selectedPipelineId ?? ''} onValueChange={(v) => onSelectedPipelineIdChange(v || null)}>
                <SelectTrigger id="new-stage-pipeline">
                  <SelectValue placeholder="Voronkani tanlang" />
                </SelectTrigger>
                <SelectContent>
                  {pipelines.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name +
                        (p.orgUnit?.name
                          ? ` · ${p.orgUnit.name}`
                          : p.department?.name
                            ? ` · ${p.department.name}`
                            : "")}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="new-stage-name">Bosqich nomi</Label>
              <Input id="new-stage-name" value={name} onChange={(e) => onNameChange(e.target.value)} placeholder="Bosqich nomi" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="new-stage-color">Rang</Label>
              <div className="flex items-center gap-2">
                <input
                  id="new-stage-color"
                  type="color"
                  value={color}
                  onChange={(e) => onColorChange(e.target.value)}
                  className="h-10 w-14 rounded border border-border bg-neutral-50 dark:bg-neutral-950 cursor-pointer"
                />
                <Input aria-label="Rang kodi" value={color} onChange={(e) => onColorChange(e.target.value)} className="font-mono w-24" />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="new-stage-type">Kategoriya</Label>
              <Select value={stageType} onValueChange={(v) => onStageTypeChange(v as StageType)}>
                <SelectTrigger id="new-stage-type">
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
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Bekor
            </Button>
            <Button type="submit" disabled={saving || !name.trim() || !selectedPipelineId}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              <span className="ml-2">Qo'shish</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
