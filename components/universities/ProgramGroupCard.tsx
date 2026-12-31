'use client'

import { Pencil, Trash2 } from 'lucide-react'

import { programLanguageLabel } from './program-group-utils'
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
    return "Ko'rsatilmagan"
  }

  return `${program.tuitionFee} ${program.currency}`
}

export function ProgramGroupCard({
  program,
  onEdit,
  onDelete,
  deleteDisabled = false,
}: ProgramGroupCardProps) {
  const detailItems = [
    {
      label: 'Fakultet',
      value: program.facultyLabel ?? "Bog'lanmagan",
      truncate: true,
    },
    {
      label: 'Til',
      value: programLanguageLabel(program.language),
      truncate: true,
    },
    {
      label: 'Davomiyligi',
      value: `${program.durationYears} yil`,
      truncate: false,
    },
    {
      label: 'Diplom ishi',
      value: program.hasDiplomaThesis ? 'Ha' : "Yo'q",
      truncate: false,
    },
    {
      label: "To'lov",
      value: formatTuition(program),
      truncate: false,
    },
  ]

  return (
    <div>
      <div className="min-w-0 space-y-3 border p-2">
        <div className="flex items-start justify-between gap-3 ">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
            <p className="truncate text-sm font-semibold text-neutral-950 dark:text-neutral-50">{program.name}</p>
            {program.degrees.map((degree) => (
              <Badge key={`${program.name}-${degree}`} variant="secondary">
                {degree}
              </Badge>
            ))}
            <Badge variant={program.isActive ? 'default' : 'secondary'}>
              {program.isActive ? 'Faol' : 'Faol emas'}
            </Badge>
            </div>
          </div>

          {onEdit || onDelete ? (
            <div className="flex shrink-0 items-center gap-1">
            {onEdit ? (
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-8 w-8"
                aria-label={`${program.name}: tahrirlash`}
                onClick={onEdit}
              >
                <Pencil className="h-4 w-4" />
              </Button>
            ) : null}
            {onDelete ? (
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-8 w-8 text-destructive hover:text-destructive"
                aria-label={`${program.name}: o'chirish`}
                disabled={deleteDisabled}
                onClick={onDelete}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            ) : null}
            </div>
          ) : null}
        </div>

        <div className="grid gap-2 text-xs sm:grid-cols-2 xl:grid-cols-4">
          {detailItems.map((item) => (
            <div
              key={`${program.name}-${item.label}`}
              className="min-w-0"
            >
              <p className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">{item.label}</p>
              <p
                className={
                  item.truncate
                    ? 'mt-1 truncate text-sm text-neutral-950 dark:text-neutral-50'
                    : 'mt-1 whitespace-normal wrap-break-word text-sm text-neutral-950 dark:text-neutral-50'
                }
              >
                {item.value}
              </p>
            </div>
          ))}
        </div>
        {program.description ? (
          <p className="text-xs text-neutral-500 dark:text-neutral-400">{program.description}</p>
        ) : null}
      </div>
    </div>
  )
}
