'use client'

import { useMemo } from 'react'
import { Download, Eye, Pencil, Trash2 } from 'lucide-react'

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import type {
  UniversityDirectoryMode,
  UniversityDirectoryModeOption,
  UniversityDirectoryRow,
} from './university-directory-utils'
import type { UniversityPdfPreviewTarget, UniversityTableRow } from './table-types'

export interface UniversitiesTableActions {
  onEdit?: (row: UniversityTableRow) => void
  onDelete?: (id: string) => void
}

export interface UniversitiesTableProps {
  rows: UniversityDirectoryRow[]
  mode: UniversityDirectoryMode
  modeOptions: UniversityDirectoryModeOption[]
  onModeChange: (mode: UniversityDirectoryMode) => void
  onUniversityClick: (universityId: string) => void
  onPreviewPdf: (target: UniversityPdfPreviewTarget) => void
  actions?: UniversitiesTableActions
}

function getBrochureDownloadUrl(universityId: string): string {
  return `/api/universities/${universityId}/brochure?disposition=attachment`
}

function buildPdfTarget(row: UniversityDirectoryRow): UniversityPdfPreviewTarget {
  return {
    universityId: row.universityId,
    universityName: row.universityName,
    brochurePdfUrl: row.brochurePdfUrl,
    brochurePdfFileName: row.brochurePdfFileName,
    brochurePdfSizeBytes: row.brochurePdfSizeBytes,
  }
}

function formatTuition(row: UniversityDirectoryRow): string {
  if (typeof row.tuitionFee !== 'number') return '—'
  const currency = row.currency || 'USD'
  return `${currency} ${new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(row.tuitionFee)}`
}

function StatusBadge({ active }: { active: boolean }) {
  return (
    <Badge variant={active ? 'default' : 'secondary'}>
      {active ? 'Faol' : 'Nofaol'}
    </Badge>
  )
}

export function UniversitiesTable({
  actions,
  mode,
  modeOptions,
  onModeChange,
  onPreviewPdf,
  onUniversityClick,
  rows,
}: UniversitiesTableProps) {
  const hasActions = mode === 'universities' && Boolean(actions?.onEdit ?? actions?.onDelete)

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
              <TableHead>
                <Select value={mode} onValueChange={(value) => onModeChange(value as UniversityDirectoryMode)}>
                  <SelectTrigger
                    aria-label="Ro'yxat turi"
                    className="h-8 w-[160px] border-0 bg-transparent px-2.5 font-semibold shadow-none"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {modeOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </TableHead>
              <TableHead>{mode === 'universities' ? 'Talabalar soni' : 'Universitet nomi'}</TableHead>
              <TableHead>{mode === 'programs' ? 'Fakultet nomi' : mode === 'faculties' ? 'Dasturlar' : 'Arizalar'}</TableHead>
              {mode === 'programs' ? <TableHead>Daraja</TableHead> : <TableHead>Holat</TableHead>}
              {mode === 'universities' ? <TableHead>Fakultetlar</TableHead> : null}
              {mode === 'universities' ? <TableHead>Dasturlar</TableHead> : null}
              {mode === 'programs' ? <TableHead>Til</TableHead> : null}
              {mode === 'programs' ? <TableHead>To'lov</TableHead> : null}
              <TableHead>PDF</TableHead>
              {hasActions ? <TableHead className="text-right">Amallar</TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const hasBrochure = Boolean(row.brochurePdfUrl)
              const previewTarget = buildPdfTarget(row)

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
                        className="h-auto p-0 text-left font-medium hover:bg-transparent hover:underline"
                        onClick={() => onUniversityClick(row.universityId)}
                      >
                        {row.name}
                      </Button>
                    </div>
                  </TableCell>

                  {mode === 'universities' ? (
                    <>
                      <TableCell className="tabular-nums">{row.uniqueStudentCount}</TableCell>
                      <TableCell className="tabular-nums">{row.applicationCount}</TableCell>
                      <TableCell><StatusBadge active={row.isActive} /></TableCell>
                      <TableCell className="tabular-nums">{row.facultyCount}</TableCell>
                      <TableCell className="tabular-nums">{row.programCount}</TableCell>
                    </>
                  ) : null}

                  {mode === 'programs' ? (
                    <>
                      <TableCell>{row.universityName}</TableCell>
                      <TableCell>{row.facultyName ?? '—'}</TableCell>
                      <TableCell>{row.degree ?? '—'}</TableCell>
                      <TableCell>{row.language ?? '—'}</TableCell>
                      <TableCell>{formatTuition(row)}</TableCell>
                    </>
                  ) : null}

                  {mode === 'faculties' ? (
                    <>
                      <TableCell>{row.universityName}</TableCell>
                      <TableCell className="tabular-nums">{row.programCount}</TableCell>
                      <TableCell><StatusBadge active={row.isActive} /></TableCell>
                    </>
                  ) : null}

                  <TableCell>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        disabled={!hasBrochure}
                        onClick={() => onPreviewPdf(previewTarget)}
                        aria-label="PDF preview"
                      >
                        <Eye className="h-4 w-4" />
                      </Button>
                      {hasBrochure ? (
                        <Button asChild variant="ghost" size="icon" className="h-8 w-8">
                          <a
                            href={getBrochureDownloadUrl(row.universityId)}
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
                            onClick={() => actions.onEdit?.(row.sourceUniversity)}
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
                            onClick={() => actions.onDelete?.(row.universityId)}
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
