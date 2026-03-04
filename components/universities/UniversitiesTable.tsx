'use client'

import { useMemo } from 'react'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import { Pencil, Trash2 } from 'lucide-react'
import { StudentCountBar } from './StudentCountBar'
import { AdmissionStatusBadge } from './AdmissionStatusBadge'
import type { UniversityTableRow } from './table-types'

export interface UniversitiesTableActions {
  onEdit?: (row: UniversityTableRow) => void
  onDelete?: (id: string) => void
}

export interface UniversitiesTableProps {
  rows: UniversityTableRow[]
  onUniversityClick: (universityId: string) => void
  actions?: UniversitiesTableActions
}

export function UniversitiesTable({ rows, onUniversityClick, actions }: UniversitiesTableProps) {
  const maxStudents = useMemo(() => {
    const counts = rows.map((row) => row.uniqueStudentCount ?? 0)
    return counts.length > 0 ? Math.max(...counts, 1) : 1
  }, [rows])

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Universitet nomi</TableHead>
          <TableHead>Talabalar soni</TableHead>
          <TableHead>Arizalar</TableHead>
          <TableHead>Qabul</TableHead>
          <TableHead>Fakultetlar</TableHead>
          <TableHead>Dasturlar</TableHead>
          {(actions?.onEdit ?? actions?.onDelete) && (
            <TableHead className="w-10" aria-label="Harakatlar" />
          )}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.id}>
            <TableCell>
              <Button
                variant="ghost"
                className="h-auto p-0 font-medium text-left hover:underline"
                onClick={() => onUniversityClick(row.id)}
              >
                {row.name}
              </Button>
            </TableCell>
            <TableCell>
              <StudentCountBar
                count={row.uniqueStudentCount ?? 0}
                maxCount={maxStudents}
              />
            </TableCell>
            <TableCell className="text-muted-foreground">
              {row._count?.applications ?? 0}
            </TableCell>
            <TableCell>
              <AdmissionStatusBadge isActive={row.isActive} />
            </TableCell>
            <TableCell className="text-muted-foreground">
              {row.faculties?.length ?? 0}
            </TableCell>
            <TableCell className="text-muted-foreground">
              {row.programs?.length ?? 0}
            </TableCell>
            {(actions?.onEdit ?? actions?.onDelete) && (
              <TableCell>
                <div className="flex items-center gap-0">
                  {actions.onEdit && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8"
                      onClick={() => actions.onEdit?.(row)}
                      aria-label="Tahrirlash"
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                  )}
                  {actions.onDelete && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-destructive hover:text-destructive"
                      onClick={() => actions.onDelete?.(row.id)}
                      aria-label="O'chirish"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
