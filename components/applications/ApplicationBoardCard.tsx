'use client'

import { useDraggable } from '@dnd-kit/core'
import { CSS } from '@dnd-kit/utilities'
import { Building2, CalendarDays, FileText, GraduationCap, GripVertical, Phone, User2 } from 'lucide-react'

import { Card, CardContent } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import type { ApplicationBoardItem } from './application-board-types'

interface ApplicationBoardCardProps {
  application: ApplicationBoardItem
  saving: boolean
}

export function ApplicationBoardCard({
  application,
  saving,
}: ApplicationBoardCardProps) {
  const { attributes, isDragging, listeners, setNodeRef, transform } = useDraggable({
    id: application.id,
    disabled: saving,
  })
  const dragStyle = transform
    ? {
        transform: CSS.Translate.toString(transform),
      }
    : undefined

  return (
    <Card
      ref={setNodeRef}
      style={dragStyle}
      className={cn(
        'touch-none border-border/70 bg-card/95 shadow-none transition-shadow',
        saving ? 'cursor-wait opacity-70' : 'cursor-grab active:cursor-grabbing',
        isDragging && 'z-20 opacity-70 shadow-lg ring-2 ring-primary/40'
      )}
      {...listeners}
      {...attributes}
    >
      <CardContent className="space-y-3 p-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <GripVertical className="h-4 w-4 shrink-0 text-muted-foreground" />
            <div className="flex min-w-0 items-center gap-2 text-sm font-semibold text-foreground">
              <User2 className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="truncate">{application.contact.name || "Nomsiz mijoz"}</span>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Building2 className="h-3.5 w-3.5" />
            <span className="truncate">{application.university.name}</span>
          </div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <GraduationCap className="h-3.5 w-3.5" />
            <span className="truncate">{application.program.name}</span>
          </div>
        </div>

        <div className="space-y-1 text-xs text-muted-foreground">
          {application.contact.phone ? (
            <div className="flex items-center gap-2">
              <Phone className="h-3.5 w-3.5" />
              <span>{application.contact.phone}</span>
            </div>
          ) : null}
          <div className="flex items-center gap-2">
            <CalendarDays className="h-3.5 w-3.5" />
            <span>{new Date(application.createdAt).toLocaleDateString('uz-UZ')}</span>
          </div>
          {application.notes ? (
            <div className="flex items-start gap-2">
              <FileText className="mt-0.5 h-3.5 w-3.5" />
              <span className="line-clamp-2">{application.notes}</span>
            </div>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}
