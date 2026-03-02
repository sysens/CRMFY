/**
 * Task Done List Component
 * 
 * Bajarilgan vazifalar ro'yxati (Virtual Scrolling bilan)
 */

'use client'

import { useRef } from 'react'
import { Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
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
  onCompleteToggle: (task: Task, done: boolean) => void
  onDelete: (task: Task) => void
}

export function TaskDoneList({
  tasks,
  loading,
  onCompleteToggle,
  onDelete,
}: TaskDoneListProps) {
  const parentRef = useRef<HTMLDivElement>(null)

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
    <div className="border-t border-border bg-background px-4 py-3 overflow-hidden flex flex-col">
      <div className="flex items-center justify-between mb-4">
        <div className="text-xs font-black text-muted-foreground uppercase tracking-widest">
          Bajarilgan vazifalar
        </div>
        <div className="text-[10px] font-bold bg-muted px-2 py-0.5 rounded-full text-muted-foreground">
          {loading ? 'Yuklanmoqda...' : `${tasks.length} ta`}
        </div>
      </div>
      
      <div 
        ref={parentRef}
        className="flex-1 overflow-auto border rounded-xl"
        style={{ height: `${DONE_LIST_HEIGHT_PX}px` }}
      >
        <Table>
          <TableHeader className="bg-muted/50 sticky top-0 z-10">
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
                <TableCell colSpan={4} className="h-24 text-center text-muted-foreground text-sm italic">
                  Bajarilgan vazifalar yo'q
                </TableCell>
              </TableRow>
            ) : (
              <>
                <TableRow>
                  <TableCell
                    colSpan={4}
                    className="p-0 border-0 h-0 align-baseline"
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
                        <span className="text-[10px] font-bold uppercase px-2 py-1 rounded bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400">
                          {getTaskTypeLabel(task.type)}
                        </span>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col">
                          <span className="font-bold text-sm line-through opacity-50">{task.title}</span>
                          {task.description && (
                            <span className="text-xs text-muted-foreground line-clamp-1">{task.description}</span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-1">
                          {task.contact && (
                            <span className="text-xs font-medium flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                              {task.contact.name}
                            </span>
                          )}
                          {task.deal && (
                            <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-orange-500" />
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
                          className="h-8 text-xs font-bold text-blue-600 hover:text-blue-700 hover:bg-blue-50"
                        >
                          Qaytarish
                        </Button>
                        <Button 
                          variant="ghost" 
                          size="icon" 
                          onClick={() => onDelete(task)}
                          className="h-8 w-8 text-muted-foreground hover:text-red-600"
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
    </div>
  )
}
