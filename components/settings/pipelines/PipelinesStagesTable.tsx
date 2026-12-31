'use client'

import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Loader2, MoreVertical, Trash } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { StageTypeBadge } from './StageTypeBadge'
import { DEFAULT_STAGE_COLOR } from './types'
import type { Stage } from './types'

const ROWS_PER_PAGE_OPTIONS = [10, 20, 50]

interface PipelinesStagesTableProps {
  stages: Stage[]
  totalCount: number
  /** Voronkada bosqich bor: ro'yxat bo'sh bo'lsa, sababi qidiruv yoki filtr */
  pipelineHasStages: boolean
  /** Berilmasa — bosqichlarni tahrirlashga ruxsat yo'q */
  onEditStage?: (stage: Stage) => void
  /** Berilmasa — bu voronka bosqichlarini o'chirib bo'lmaydi */
  onDeleteStage?: (id: string) => void
  deletingStageId: string | null
  rowsPerPage: number
  onRowsPerPageChange: (n: number) => void
  stagePage: number
  totalPages: number
  onPageChange: (page: number) => void
}

export function PipelinesStagesTable({
  stages,
  totalCount,
  pipelineHasStages,
  onEditStage,
  onDeleteStage,
  deletingStageId,
  rowsPerPage,
  onRowsPerPageChange,
  stagePage,
  totalPages,
  onPageChange,
}: PipelinesStagesTableProps) {
  const hasStages = stages.length > 0
  // Eng kichik sahifa hajmi bilan solishtiriladi: 50 tanlangach ham uni qaytarib kichraytirish mumkin
  const showPagination = totalCount > ROWS_PER_PAGE_OPTIONS[0]

  return (
    <div className="space-y-4">
      <div className="bg-neutral-50 dark:bg-neutral-900">
        <Table>
          <TableHeader>
            <TableRow className="border-border hover:bg-transparent">
              <TableHead className="text-neutral-500 dark:text-neutral-400">Bosqich nomi</TableHead>
              <TableHead className="text-neutral-500 dark:text-neutral-400">Rang</TableHead>
              <TableHead className="text-neutral-500 dark:text-neutral-400">Turi</TableHead>
              <TableHead className="text-neutral-500 dark:text-neutral-400">Tartib</TableHead>
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {!hasStages ? (
              <TableRow>
                <TableCell colSpan={5} className="text-center text-neutral-500 dark:text-neutral-400 text-sm py-8">
                  {pipelineHasStages
                    ? "Qidiruv yoki filtr bo'yicha bosqich topilmadi."
                    : "Bosqichlar yo'q. \"Yangi bosqich\" orqali qo'shing."}
                </TableCell>
              </TableRow>
            ) : (
              stages.map((row) => {
                const deleting = deletingStageId === row.id
                return (
                  <TableRow key={row.id} className="border-border hover:bg-neutral-200/50 dark:hover:bg-neutral-800/50">
                    <TableCell>
                      <span className="font-medium text-neutral-950 dark:text-neutral-50">{row.name}</span>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span
                          className="h-4 w-4 rounded-full border border-border"
                          style={{ backgroundColor: row.color || DEFAULT_STAGE_COLOR }}
                        />
                        <span className="text-xs text-neutral-500 dark:text-neutral-400 font-mono">
                          {row.color || DEFAULT_STAGE_COLOR}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <StageTypeBadge stageType={row.stageType || 'normal'} />
                    </TableCell>
                    <TableCell className="text-neutral-500 dark:text-neutral-400">{row.order}</TableCell>
                    <TableCell>
                      {onEditStage || onDeleteStage ? (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`${row.name} amallari`}>
                              <MoreVertical className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {onEditStage ? (
                              <DropdownMenuItem onClick={() => onEditStage(row)}>Tahrirlash</DropdownMenuItem>
                            ) : null}
                            {onDeleteStage ? (
                              <DropdownMenuItem
                                className="text-destructive"
                                onClick={() => onDeleteStage(row.id)}
                                disabled={deleting}
                              >
                                {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash className="h-4 w-4" />}
                                <span className="ml-2">O'chirish</span>
                              </DropdownMenuItem>
                            ) : null}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      ) : null}
                    </TableCell>
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>

      {showPagination && (
        <div className="flex items-center justify-between rounded-lg border border-border bg-neutral-50 dark:bg-neutral-900 px-4 py-3">
          <span className="text-sm text-neutral-500 dark:text-neutral-400">
            Jami {totalCount} ta bosqich.
          </span>
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <span className="text-sm text-neutral-500 dark:text-neutral-400">Sahifa</span>
              <Select
                value={String(rowsPerPage)}
                onValueChange={(v) => {
                  onRowsPerPageChange(Number(v))
                  onPageChange(0)
                }}
              >
                <SelectTrigger className="h-8 w-20" aria-label="Sahifadagi bosqichlar soni">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ROWS_PER_PAGE_OPTIONS.map((count) => (
                    <SelectItem key={count} value={String(count)}>
                      {count}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <span className="text-sm text-neutral-950 dark:text-neutral-50">
              {stagePage + 1} / {totalPages}
            </span>
            <div className="flex items-center gap-1">
              <Button variant="outline" size="icon" className="h-8 w-8" aria-label="Birinchi sahifa" onClick={() => onPageChange(0)} disabled={stagePage === 0}>
                <ChevronsLeft className="h-4 w-4" />
              </Button>
              <Button
                variant="outline"
                size="icon"
                className="h-8 w-8"
                aria-label="Oldingi sahifa"
                onClick={() => onPageChange(Math.max(0, stagePage - 1))}
                disabled={stagePage === 0}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button
                variant="outline"
                size="icon"
                className="h-8 w-8"
                aria-label="Keyingi sahifa"
                onClick={() => onPageChange(Math.min(totalPages - 1, stagePage + 1))}
                disabled={stagePage >= totalPages - 1}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
              <Button
                variant="outline"
                size="icon"
                className="h-8 w-8"
                aria-label="Oxirgi sahifa"
                onClick={() => onPageChange(totalPages - 1)}
                disabled={stagePage >= totalPages - 1}
              >
                <ChevronsRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
