'use client'

import { Building2, CalendarDays, FileText, GraduationCap, Phone, User2 } from 'lucide-react'

import { Card, CardContent } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { ApplicationBoardColumn, ApplicationBoardItem } from './application-board-types'

interface ApplicationBoardCardProps {
  application: ApplicationBoardItem
  columns: ApplicationBoardColumn[]
  saving: boolean
  onMove: (applicationId: string, status: ApplicationBoardColumn['status']) => void
}

export function ApplicationBoardCard({
  application,
  columns,
  saving,
  onMove,
}: ApplicationBoardCardProps) {
  return (
    <Card className="border-border/70 bg-card/95 shadow-none">
      <CardContent className="space-y-3 p-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <User2 className="h-4 w-4 text-muted-foreground" />
            <span className="truncate">{application.contact.name || "Nomsiz mijoz"}</span>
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

        <div className="space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Bosqichni o'zgartirish
          </div>
          <Select
            value={application.status}
            onValueChange={(value) => onMove(application.id, value as ApplicationBoardColumn['status'])}
            disabled={saving}
          >
            <SelectTrigger className="h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {columns.map((column) => (
                <SelectItem key={column.status} value={column.status}>
                  {column.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </CardContent>
    </Card>
  )
}
