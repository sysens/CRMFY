'use client'

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import type { ApplicationTableRow } from './table-types'

export interface StudentDetailModalProps {
  application: ApplicationTableRow | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

function DetailRow({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-sm">{value ?? '—'}</span>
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
          <DialogTitle>O&apos;quvchi ma&apos;lumotlari</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4 py-2">
          <DetailRow label="Ism" value={application.contact.name} />
          <DetailRow label="Email" value={application.contact.email} />
          <DetailRow label="Telefon" value={application.contact.phone} />
          <DetailRow label="Universitet" value={application.university.name} />
          <DetailRow label="Shahar" value={application.university.city} />
          <DetailRow label="Dastur" value={application.program.name} />
          <DetailRow label="Daraja" value={application.program.degree} />
          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">Ariza holati</span>
            <Badge variant="outline">{application.status}</Badge>
          </div>
          {stage && (
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">Deal bosqichi</span>
              <Badge
                variant="secondary"
                className="border-0 w-fit"
                style={
                  stage.color
                    ? { backgroundColor: `${stage.color}20`, color: stage.color }
                    : undefined
                }
              >
                {stage.name}
              </Badge>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
