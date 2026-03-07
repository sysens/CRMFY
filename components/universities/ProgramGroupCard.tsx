'use client'

import { Pencil, Trash2 } from 'lucide-react'

import type { ProgramGroupDraft } from './types'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

interface ProgramGroupCardProps {
  program: ProgramGroupDraft
  onEdit?: () => void
  onDelete?: () => void
  deleteDisabled?: boolean
}

function formatTuition(program: ProgramGroupDraft): string {
  if (program.tuitionFee === null) {
    return "To'lov ko'rsatilmagan"
  }

  return `${program.tuitionFee} ${program.currency}`
}

export function ProgramGroupCard({
  program,
  onEdit,
  onDelete,
  deleteDisabled = false,
}: ProgramGroupCardProps) {
  return (
    <div className="rounded-xl border border-border/70 bg-card/60 p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <p className="truncate text-sm font-semibold text-foreground">{program.name}</p>
            {program.degrees.map((degree) => (
              <Badge key={`${program.name}-${degree}`} variant="secondary">
                {degree}
              </Badge>
            ))}
            <Badge variant={program.isActive ? 'default' : 'secondary'}>
              {program.isActive ? 'Faol' : 'Faol emas'}
            </Badge>
          </div>
          <div className="grid gap-2 text-xs text-muted-foreground sm:grid-cols-2 xl:grid-cols-4">
            <div className="min-w-0">
              <span className="font-medium text-foreground/80">Fakultet:</span>{' '}
              <span className="inline-block max-w-full truncate align-bottom">
                {program.facultyLabel ?? "Bog'lanmagan"}
              </span>
            </div>
            <div>
              <span className="font-medium text-foreground/80">Til:</span> {program.language}
            </div>
            <div>
              <span className="font-medium text-foreground/80">Davomiylik:</span>{' '}
              {program.durationYears} yil
            </div>
            <div>
              <span className="font-medium text-foreground/80">To'lov:</span> {formatTuition(program)}
            </div>
          </div>
          {program.description ? (
            <p className="text-xs text-muted-foreground">{program.description}</p>
          ) : null}
        </div>

        {onEdit || onDelete ? (
          <div className="flex shrink-0 items-center gap-2 self-start">
            {onEdit ? (
              <Button type="button" size="sm" variant="outline" onClick={onEdit}>
                <Pencil className="mr-2 h-4 w-4" />
                Tahrirlash
              </Button>
            ) : null}
            {onDelete ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="text-destructive hover:text-destructive"
                disabled={deleteDisabled}
                onClick={onDelete}
              >
                <Trash2 className="mr-2 h-4 w-4" />
                O'chirish
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}
