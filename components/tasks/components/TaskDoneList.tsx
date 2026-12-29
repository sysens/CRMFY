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
  loading: boolean
  hasMore?: boolean
  onLoadMore?: () => void
  onCompleteToggle: (task: Task, done: boolean) => void
  onDelete: (task: Task) => void
}

export function TaskDoneList({
  tasks,
  loading,
  hasMore = false,
  onLoadMore,
  onCompleteToggle,
  onDelete,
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

  const getTaskTypeLabel = (type: Task['type']): string => {
    return TASK_TYPE_LABELS[type] || type
  }

  return (
    <Card className="overflow-hidden border-border/70 bg-neutral-50/85 dark:bg-neutral-900/65 shadow-none">
      <CardHeader className="border-b border-border/70 pb-4">
        <div className="flex items-center justify-between gap-3">
          <CardTitle className="text-xs font-black uppercase tracking-widest text-neutral-500 dark:text-neutral-400">
            Bajarilgan vazifalar
          </CardTitle>
          <Badge variant="secondary">{loading ? 'Yuklanmoqda...' : `${tasks.length}${hasMore ? '+' : ''} ta`}</Badge>
        </div>
      </CardHeader>
      
      <CardContent className="overflow-hidden p-4">
        <div 
          ref={parentRef}
          className="flex-1 overflow-auto rounded-xl border border-border/70"
          style={{ height: `${DONE_LIST_HEIGHT_PX}px` }}
        >
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-neutral-200/50 dark:bg-neutral-800/50">
              <TableRow>
                <TableHead className="w-[100px] text-[10px] font-bold uppercase">Turi</TableHead>
                <TableHead className="text-[10px] font-bold uppercase">Vazifa</TableHead>
                <TableHead className="text-[10px] font-bold uppercase">Mijoz / Bitim</TableHead>
                <TableHead className="text-[10px] font-bold uppercase text-right">Amallar</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody style={{ position: 'relative' }}>
              {tasks.length === 0 && !loading ? (
                <TableRow>
                  <TableCell colSpan={4} className="h-24 text-center text-sm italic text-neutral-500 dark:text-neutral-400">
                    Bajarilgan vazifalar yo&apos;q
                  </TableCell>
                </TableRow>
              ) : (
                <>
                  <TableRow>
                    <TableCell
                      colSpan={4}
                      className="h-0 border-0 p-0 align-baseline"
                      style={{ height: `${virtualizer.getTotalSize()}px`, padding: 0, lineHeight: 0, border: 0 }}
                    />
                  </TableRow>
                  {virtualizer.getVirtualItems().map((virtualRow) => {
                    const task = tasks[virtualRow.index]
                    return (
                      <TableRow
                        key={task.id}
                        className="group absolute left-0 right-0 w-full table-row"
                        style={{
                          top: virtualRow.start,
                          position: 'absolute',
                        }}
                      >
                        <TableCell>
                          <Badge variant="outline" className="text-[10px] font-semibold uppercase text-emerald-700 dark:text-emerald-400">
                            {getTaskTypeLabel(task.type)}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col">
                            <span className="text-sm font-bold opacity-60 line-through">{task.title}</span>
                            {task.description && (
                              <span className="line-clamp-1 text-xs text-neutral-500 dark:text-neutral-400">{task.description}</span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col gap-1">
                            {task.contact && (
                              <span className="flex items-center gap-1 text-xs font-medium">
                                <span className="h-1.5 w-1.5 rounded-full bg-orange-500" />
                                {task.contact.name}
                              </span>
                            )}
                            {task.deal && (
                              <span className="flex items-center gap-1 text-[10px] text-neutral-500 dark:text-neutral-400">
                                <span className="h-1.5 w-1.5 rounded-full bg-orange-500" />
                                {task.deal.title}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-right">
                          <Button 
                            variant="ghost" 
                            size="sm" 
                            onClick={() => onCompleteToggle(task, false)}
                            className="h-8 text-xs font-bold text-orange-500 hover:text-orange-500"
                          >
                            Qaytarish
                          </Button>
                          <Button 
                            variant="ghost" 
                            size="icon" 
                            onClick={() => onDelete(task)}
                            className="h-8 w-8 text-neutral-500 dark:text-neutral-400 hover:text-red-600"
                          >
                            <Trash2 size={14} />
                          </Button>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </>
              )}
            </TableBody>
          </Table>
        </div>
        {hasMore && onLoadMore ? (
          <div className="mt-3 flex justify-center">
            <Button variant="outline" size="sm" className="h-8 rounded-lg text-xs" disabled={loading} onClick={onLoadMore}>
              {loading ? 'Yuklanmoqda...' : "Ko'proq yuklash"}
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
