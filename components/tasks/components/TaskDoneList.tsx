/**
 * Task Done List Component
 * 
 * Bajarilgan vazifalar ro'yxati (Virtual Scrolling bilan)
 */

'use client'

import { useRef } from 'react'
import { Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { useVirtualizer } from '@tanstack/react-virtual'
import type { Task } from '../types'
import { DONE_LIST_HEIGHT_PX, TASK_ROW_ESTIMATE_HEIGHT_PX, VIRTUAL_SCROLL_OVERSCAN, TASK_TYPE_LABELS } from '../constants'

interface TaskDoneListProps {
  tasks: Task[]
  /** Qidiruv yoki filtr yoqilgan: `tasks` yuklanganlarning bir qismi */
  filtered?: boolean
  loading: boolean
  error?: string | null
  onRetry?: () => void
  hasMore?: boolean
  onLoadMore?: () => void
  onCompleteToggle: (task: Task, done: boolean) => void
  onDelete: (task: Task) => void
  canDelete: (task: Task) => boolean
  canEdit: (task: Task) => boolean
}

function SpacerRow({ height }: { height: number }) {
  return height > 0 ? (
    <tr aria-hidden="true">
      <td colSpan={4} style={{ height, padding: 0 }} />
    </tr>
  ) : null
}

export function TaskDoneList({
  tasks,
  filtered = false,
  loading,
  error,
  onRetry,
  hasMore = false,
  onLoadMore,
  onCompleteToggle,
  onDelete,
  canDelete,
  canEdit,
}: TaskDoneListProps) {
  const parentRef = useRef<HTMLDivElement>(null)

  // TanStack Virtual bu hookni intentionally function-returning API bilan beradi;
  // bu yerda lint false-positive bo'lgani uchun lokal disable ishlatiladi.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: tasks.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => TASK_ROW_ESTIMATE_HEIGHT_PX,
    overscan: VIRTUAL_SCROLL_OVERSCAN,
  })
  // Qatorlar jadval oqimida qoladi (ustunlar sarlavhaga mos), ko'rinmaydigan qism o'rnini bo'sh qatorlar egallaydi
  const virtualRows = virtualizer.getVirtualItems()
  const spaceAbove = virtualRows[0]?.start ?? 0
  const spaceBelow = virtualizer.getTotalSize() - (virtualRows.at(-1)?.end ?? 0)

  const getTaskTypeLabel = (type: Task['type']): string => {
    return TASK_TYPE_LABELS[type] || type
  }

  return (
    // Ko'pi bilan sahifaning yarmi: aks holda past ekranda taxta yo'qolib, "Ko'proq yuklash" kesilib qolardi
    <Card className="max-h-1/2 shrink-0 overflow-hidden border-border/70 bg-neutral-50/85 dark:bg-neutral-900/65 shadow-none">
      <CardHeader className="border-b border-border/70 pb-4">
        <div className="flex items-center justify-between gap-3">
          <CardTitle className="text-xs font-black uppercase tracking-widest text-neutral-500 dark:text-neutral-400">
            Bajarilgan vazifalar
          </CardTitle>
          <Badge variant="secondary">{loading ? 'Yuklanmoqda...' : `${tasks.length}${hasMore ? '+' : ''} ta`}</Badge>
        </div>
      </CardHeader>
      
      <CardContent className="flex min-h-0 flex-col overflow-hidden p-4">
        {error ? (
          <div
            role="alert"
            className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            {error}
            {onRetry ? (
              <Button variant="outline" size="sm" className="h-8 rounded-lg text-xs" disabled={loading} onClick={onRetry}>
                Qayta urinish
              </Button>
            ) : null}
          </div>
        ) : null}
        <div
          ref={parentRef}
          // Table o'z o'ramida overflow beradi: u ochilmasa sarlavha shu yerga emas, o'ramga yopishib, ro'yxat bilan ketib qoladi
          className="min-h-0 overflow-auto rounded-xl border border-border/70 [&>[data-slot=table-container]]:overflow-visible"
          style={{ height: `${DONE_LIST_HEIGHT_PX}px` }}
        >
          <Table className="min-w-[640px] table-fixed">
            <TableHeader className="sticky top-0 z-10 bg-neutral-100 dark:bg-neutral-800">
              <TableRow>
                <TableHead className="w-[100px] text-[10px] font-bold uppercase">Turi</TableHead>
                <TableHead className="text-[10px] font-bold uppercase">Vazifa</TableHead>
                <TableHead className="text-[10px] font-bold uppercase">Mijoz / Bitim</TableHead>
                <TableHead className="text-[10px] font-bold uppercase text-right">Amallar</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tasks.length === 0 ? (loading || error ? null : (
                <TableRow>
                  <TableCell colSpan={4} className="h-24 text-center text-sm italic text-neutral-500 dark:text-neutral-400">
                    {filtered ? 'Mos vazifa topilmadi' : "Bajarilgan vazifalar yo'q"}
                  </TableCell>
                </TableRow>
              )) : (
                <>
                  <SpacerRow height={spaceAbove} />
                  {virtualRows.map((virtualRow) => {
                    const task = tasks[virtualRow.index]
                    return (
                      <TableRow
                        key={task.id}
                        ref={virtualizer.measureElement}
                        data-index={virtualRow.index}
                      >
                        <TableCell>
                          <Badge variant="outline" className="text-[10px] font-semibold uppercase text-emerald-700 dark:text-emerald-400">
                            {getTaskTypeLabel(task.type)}
                          </Badge>
                        </TableCell>
                        <TableCell className="whitespace-normal break-words">
                          <div className="flex flex-col">
                            <span className="text-sm font-bold opacity-60 line-through">{task.title}</span>
                            {task.description && (
                              <span className="line-clamp-1 text-xs text-neutral-500 dark:text-neutral-400">{task.description}</span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="whitespace-normal break-words">
                          <div className="flex flex-col gap-1">
                            {task.contact && (
                              <span className="flex items-center gap-1 text-xs font-medium">
                                <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                                {task.contact.name}
                              </span>
                            )}
                            {!task.contact && task.lead && (
                              <span className="flex items-center gap-1 text-xs font-medium">
                                <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                                {task.lead.name || task.lead.title}
                              </span>
                            )}
                            {task.deal && (
                              <span className="flex items-center gap-1 text-[10px] text-neutral-500 dark:text-neutral-400">
                                <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                                {task.deal.title}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-right">
                          {canEdit(task) ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => onCompleteToggle(task, false)}
                              className="h-8 text-xs font-bold text-primary hover:text-primary"
                            >
                              Qaytarish
                            </Button>
                          ) : null}
                          {canDelete(task) ? (
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => onDelete(task)}
                              className="h-8 w-8 text-neutral-500 dark:text-neutral-400 hover:text-red-600"
                              aria-label="Vazifani o'chirish"
                            >
                              <Trash2 size={14} />
                            </Button>
                          ) : null}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                  <SpacerRow height={spaceBelow} />
                </>
              )}
            </TableBody>
          </Table>
        </div>
        {hasMore && onLoadMore ? (
          <div className="mt-3 flex flex-col items-center gap-2">
            {filtered ? (
              <p role="status" className="text-center text-[11px] text-neutral-500 dark:text-neutral-400">
                Qidiruv va filtr faqat yuklanganlar ichida ishlaydi.
              </p>
            ) : null}
            <Button variant="outline" size="sm" className="h-8 rounded-lg text-xs" disabled={loading} onClick={onLoadMore}>
              {loading ? 'Yuklanmoqda...' : "Ko'proq yuklash"}
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
