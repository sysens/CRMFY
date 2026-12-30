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
import { getApplicationWorkflowStageDefinition } from '@/lib/shared/application-workflow'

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
        style={stage.color ? { backgroundColor: `${stage.color}20`, color: stage.color } : undefined}
      >
        {stage.name}
      </Badge>
    )
  }

  return (
    <Badge variant="outline">{getApplicationWorkflowStageDefinition(application.status).name}</Badge>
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
        {applications.map((application) => (
          <TableRow key={application.id}>
            <TableCell>
              <Button
                variant="ghost"
                className="h-auto p-0 font-medium text-left hover:underline"
                onClick={() => onStudentClick(application)}
              >
                {application.contact.name ?? '-'}
              </Button>
            </TableCell>
            <TableCell className="text-neutral-500 dark:text-neutral-400">
              {application.contact.phone ?? '-'}
            </TableCell>
            <TableCell className="text-neutral-500 dark:text-neutral-400">
              {application.contact.email ?? '-'}
            </TableCell>
            <TableCell>
              <div className="space-y-1">
                <div>{application.program.name}</div>
                {application.program.faculty?.name ? (
                  <div className="text-xs text-neutral-500 dark:text-neutral-400">
                    {application.program.faculty.name}
                  </div>
                ) : null}
              </div>
            </TableCell>
            <TableCell>
              <StatusBadge application={application} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
