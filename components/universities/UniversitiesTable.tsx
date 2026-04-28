'use client'

import { useMemo } from 'react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import { Download, Eye, Pencil, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import type { UniversityTableRow } from './table-types'

export interface UniversitiesTableActions {
  onEdit?: (row: UniversityTableRow) => void
  onDelete?: (id: string) => void
}

export interface UniversitiesTableProps {
  rows: UniversityTableRow[]
  onUniversityClick: (universityId: string) => void
  onPreviewPdf: (row: UniversityTableRow) => void
  actions?: UniversitiesTableActions
}

function getBrochureDownloadUrl(universityId: string): string {
  return `/api/universities/${universityId}/brochure?disposition=attachment`
}

export function UniversitiesTable({
  actions,
  onPreviewPdf,
  onUniversityClick,
  rows,
}: UniversitiesTableProps) {
  const hasActions = Boolean(actions?.onEdit ?? actions?.onDelete)

  const getInitials = useMemo(
    () => (name: string) =>
      name
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() ?? '')
        .join('') || 'UN',
    []
  )

  return (
    <div className="w-full">
      <div className="[&>div]:rounded-sm [&>div]:border">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Universitet nomi</TableHead>
              <TableHead>Talabalar soni</TableHead>
              <TableHead>Arizalar</TableHead>
              <TableHead>Holat</TableHead>
              <TableHead>Fakultetlar</TableHead>
              <TableHead>Dasturlar</TableHead>
              <TableHead>PDF</TableHead>
              {hasActions ? <TableHead className="text-right">Amallar</TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const hasBrochure = Boolean(row.brochurePdfUrl)

              return (
                <TableRow key={row.id}>
                  <TableCell>
                    <div className="flex items-center gap-3">
                      <Avatar className="h-9 w-9">
                        <AvatarImage src={row.logoUrl ?? undefined} alt={row.name} />
                        <AvatarFallback className="text-xs">{getInitials(row.name)}</AvatarFallback>
                      </Avatar>
                      <Button
                        variant="ghost"
                        className="h-auto p-0 font-medium text-left hover:bg-transparent hover:underline"
                        onClick={() => onUniversityClick(row.id)}
                      >
                        {row.name}
                      </Button>
                    </div>
                  </TableCell>
                  <TableCell className="tabular-nums">{row.uniqueStudentCount ?? 0}</TableCell>
                  <TableCell className="tabular-nums">{row._count?.applications ?? 0}</TableCell>
                  <TableCell>
                    <Badge variant={row.isActive ? 'default' : 'secondary'}>
                      {row.isActive ? 'Faol' : 'Nofaol'}
                    </Badge>
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {row._count?.faculties ?? row.faculties?.length ?? 0}
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {row._count?.programs ?? row.programs?.length ?? 0}
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        disabled={!hasBrochure}
                        onClick={() => onPreviewPdf(row)}
                        aria-label="PDF preview"
                      >
                        <Eye className="h-4 w-4" />
                      </Button>
                      {hasBrochure ? (
                        <Button asChild variant="ghost" size="icon" className="h-8 w-8">
                          <a
                            href={getBrochureDownloadUrl(row.id)}
                            download
                            aria-label="PDF yuklab olish"
                          >
                            <Download className="h-4 w-4" />
                          </a>
                        </Button>
                      ) : (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          disabled
                          aria-label="PDF yuklab olish"
                        >
                          <Download className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                  {hasActions ? (
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        {actions?.onEdit ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            onClick={() => actions.onEdit?.(row)}
                            aria-label="Tahrirlash"
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                        ) : null}
                        {actions?.onDelete ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-destructive hover:text-destructive"
                            onClick={() => actions.onDelete?.(row.id)}
                            aria-label="O'chirish"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  ) : null}
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
