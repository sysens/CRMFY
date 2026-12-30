'use client'

import React from 'react'
import { Loader2 } from 'lucide-react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import {
  LABEL_ADD_STAGE,
  LABEL_CANCEL,
  LABEL_CREATE_STAGE,
  PLACEHOLDER_STAGE_NAME,
  TEXT_STAGE_NAME_LABEL,
  TEXT_CATEGORY_LABEL,
  TEXT_ACTIVE_STAGE,
  TEXT_WON_STAGE,
  TEXT_LOST_STAGE,
} from '../constants'

export type StageType = 'normal' | 'won' | 'lost'

interface AddStageDialogProps {
  isOpen: boolean
  onOpenChange: (open: boolean) => void
  stageName: string
  onStageNameChange: (name: string) => void
  stageType: StageType
  onStageTypeChange: (type: StageType) => void
  onSubmit: () => void
  isLoading: boolean
}

export function AddStageDialog({
  isOpen,
  onOpenChange,
  stageName,
  onStageNameChange,
  stageType,
  onStageTypeChange,
  onSubmit,
  isLoading,
}: AddStageDialogProps) {
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !isLoading && stageName.trim()) {
      onSubmit()
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{LABEL_ADD_STAGE}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-4">
          <div className="space-y-2">
            <label htmlFor="new-stage-name" className="text-sm font-medium">{TEXT_STAGE_NAME_LABEL}</label>
            <Input
              id="new-stage-name"
              autoFocus
              placeholder={PLACEHOLDER_STAGE_NAME}
              value={stageName}
              onChange={(e) => onStageNameChange(e.target.value)}
              onKeyDown={handleKeyDown}
            />
            <p className="text-[10px] text-neutral-500 dark:text-neutral-400">
              Bosqich nomini xohlagancha qo'yishingiz mumkin.
            </p>
          </div>
          <div className="space-y-2">
            <p id="new-stage-type" className="text-sm font-medium">{TEXT_CATEGORY_LABEL}</p>
            <div role="group" aria-labelledby="new-stage-type" className="flex gap-2">
              <Button
                type="button"
                aria-pressed={stageType === 'normal'}
                variant={stageType === 'normal' ? 'default' : 'outline'}
                size="sm"
                className="flex-1 text-xs"
                onClick={() => onStageTypeChange('normal')}
              >
                {TEXT_ACTIVE_STAGE}
              </Button>
              <Button
                type="button"
                aria-pressed={stageType === 'won'}
                variant={stageType === 'won' ? 'default' : 'outline'}
                size="sm"
                className="flex-1 text-xs"
                onClick={() => onStageTypeChange('won')}
              >
                {TEXT_WON_STAGE}
              </Button>
              <Button
                type="button"
                aria-pressed={stageType === 'lost'}
                variant={stageType === 'lost' ? 'default' : 'outline'}
                size="sm"
                className="flex-1 text-xs"
                onClick={() => onStageTypeChange('lost')}
              >
                {TEXT_LOST_STAGE}
              </Button>
            </div>
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              {LABEL_CANCEL}
            </Button>
            <Button
              onClick={onSubmit}
              disabled={isLoading || !stageName.trim()}
            >
              {isLoading && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
              {LABEL_CREATE_STAGE}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
