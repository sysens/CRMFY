'use client'

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import type { ApplicationTableRow } from './table-types'

export interface StudentsTableProps {
  applications: ApplicationTableRow[]
  onStudentClick: (application: ApplicationTableRow) => void
}

function StatusBadge({ application }: { application: ApplicationTableRow }) {
  const stage = application.deal?.stage
  if (stage) {
    return (
      <Badge
        variant="secondary"
        className="border-0"
        style={
          stage.color
            ? { backgroundColor: `${stage.color}20`, color: stage.color }
            : undefined
        }
      >
        {stage.name}
      </Badge>
    )
  }
  return (
    <Badge variant="outline">
      {application.status}
    </Badge>
  )
}

export function StudentsTable({ applications, onStudentClick }: StudentsTableProps) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Ism</TableHead>
          <TableHead>Telefon</TableHead>
          <TableHead>Email</TableHead>
          <TableHead>Dastur</TableHead>
          <TableHead>Joriy holat</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {applications.map((app) => (
          <TableRow key={app.id}>
            <TableCell>
              <Button
                variant="ghost"
                className="h-auto p-0 font-medium text-left hover:underline"
                onClick={() => onStudentClick(app)}
              >
                {app.contact.name ?? '—'}
              </Button>
            </TableCell>
            <TableCell className="text-muted-foreground">
              {app.contact.phone ?? '—'}
            </TableCell>
            <TableCell className="text-muted-foreground">
              {app.contact.email ?? '—'}
            </TableCell>
            <TableCell>{app.program.name}</TableCell>
            <TableCell>
              <StatusBadge application={app} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
