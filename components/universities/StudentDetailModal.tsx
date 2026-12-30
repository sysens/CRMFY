'use client'

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { getApplicationWorkflowStageDefinition } from '@/lib/shared/application-workflow'

import type { ApplicationTableRow } from './table-types'

export interface StudentDetailModalProps {
  application: ApplicationTableRow | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

function DetailRow({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-neutral-500 dark:text-neutral-400">{label}</span>
      <span className="text-sm">{value ?? '-'}</span>
    </div>
  )
}

export function StudentDetailModal({
  application,
  open,
  onOpenChange,
}: StudentDetailModalProps) {
  if (!application) return null

  const stage = application.deal?.stage

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>O'quvchi ma'lumotlari</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4 py-2">
          <DetailRow label="Ism" value={application.contact.name} />
          <DetailRow label="Email" value={application.contact.email} />
          <DetailRow label="Telefon" value={application.contact.phone} />
          <DetailRow label="Universitet" value={application.university.name} />
          <DetailRow label="Shahar" value={application.university.city} />
          <DetailRow label="Dastur" value={application.program.name} />
          <DetailRow label="Fakultet" value={application.program.faculty?.name ?? null} />
          <DetailRow label="Daraja" value={application.program.degree} />
          <div className="flex flex-col gap-1">
            <span className="text-xs text-neutral-500 dark:text-neutral-400">Ariza holati</span>
            <Badge variant="outline">
              {getApplicationWorkflowStageDefinition(application.status).name}
            </Badge>
          </div>
          {stage ? (
            <div className="flex flex-col gap-1">
              <span className="text-xs text-neutral-500 dark:text-neutral-400">Deal bosqichi</span>
              <Badge
                variant="secondary"
                className="w-fit border-0"
                style={stage.color ? { backgroundColor: `${stage.color}20`, color: stage.color } : undefined}
              >
                {stage.name}
              </Badge>
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  )
}
