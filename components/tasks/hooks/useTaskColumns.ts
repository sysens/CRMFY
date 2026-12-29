/**
 * Task Columns Hook
 * 
 * Vazifalar ustunlarini boshqarish uchun custom hook
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CustomTaskStage, Task, TaskColumn, TaskView } from '../types'
import { logger } from '@/lib/utils/logger'
import { fetchWithTimeout } from '@/lib/utils/fetchWithTimeout'
import { NETWORK_TIMEOUT_MS } from '../constants'

const DEFAULT_DAY_COLUMNS: Omit<TaskColumn, 'tasks'>[] = [
  { id: 'overdue', title: 'MUDDATI O\'TGAN VAZIFALAR', accentColor: 'bg-red-400/75', headerTextColor: 'text-red-600' },
  { id: 'today', title: 'BUGUNGI VAZIFALAR', accentColor: 'bg-green-400/75', headerTextColor: 'text-green-600' },
  { id: 'tomorrow', title: 'ERTAGI VAZIFALAR', accentColor: 'bg-gray-400/75', headerTextColor: 'text-neutral-500 dark:text-neutral-400' },
  { id: 'next_week', title: 'KELGUSI HAFTADAGI VAZIFALAR', accentColor: 'bg-gray-400/75', headerTextColor: 'text-neutral-500 dark:text-neutral-400' },
]

function startOfTodayLocal() {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d
}

function formatDateKey(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function formatDateBucketId(date: Date): `date-${string}` {
  return `date-${formatDateKey(date)}`
}

function parseDateInput(dateKey: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    return null
  }

  const [year, month, day] = dateKey.split('-').map(Number)
  const parsed = new Date(year, month - 1, day, 0, 0, 0, 0)
  if (Number.isNaN(parsed.getTime())) {
    return null
  }

  if (formatDateKey(parsed) !== dateKey) {
    return null
  }

  return parsed
}

function toUserDateKey(dateLike: string | Date, tzOffsetMinutes: number): string {
  const source = typeof dateLike === 'string' ? new Date(dateLike) : dateLike
  if (Number.isNaN(source.getTime())) {
    return ''
  }

  // Date obyekt UTC nuqtani ifodalaydi, shu nuqtani user timezone kuniga o'tkazamiz.
  const shifted = new Date(source.getTime() - tzOffsetMinutes * 60_000)
  const year = shifted.getUTCFullYear()
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0')
  const day = String(shifted.getUTCDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/** Ustun ichida: avval qo'lda belgilangan tartib (sortOrder), keyin muddat */
export function sortColumnTasks(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) => {
    const orderDiff = (a.sortOrder ?? 0) - (b.sortOrder ?? 0)
    if (orderDiff !== 0) return orderDiff
    return new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime()
  })
}

function createColumnTitle(date: Date): string {
  return date
    .toLocaleDateString('uz-UZ', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    })
    .toUpperCase()
}

interface UseTaskColumnsProps {
  view: TaskView
  tzOffsetMinutes: number
  customStages: CustomTaskStage[]
}

interface UseTaskColumnsReturn {
  columns: TaskColumn[]
  setColumns: React.Dispatch<React.SetStateAction<TaskColumn[]>>
  loading: boolean
  error: string | null
  loadColumns: () => Promise<void>
  tasksById: Map<string, Task>
  findColumnId: (id: string) => string | undefined
}

export function useTaskColumns({ view, tzOffsetMinutes, customStages }: UseTaskColumnsProps): UseTaskColumnsReturn {
  const [columns, setColumns] = useState<TaskColumn[]>(() => 
    DEFAULT_DAY_COLUMNS.map((col) => ({ ...col, tasks: [] }))
  )
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const activeAbortRef = useRef<AbortController | null>(null)
  const latestRequestIdRef = useRef(0)

  const tasksById = useMemo(() => {
    const map = new Map<string, Task>()
    for (const col of columns) {
      for (const t of col.tasks) {
        map.set(t.id, t)
      }
    }
    return map
  }, [columns])

  const findColumnId = useCallback((id: string) => {
    return columns.find((col) => col.tasks.some((task) => task.id === id))?.id || 
           columns.find((col) => col.id === id)?.id
  }, [columns])

  const loadColumns = useCallback(async () => {
    const requestId = latestRequestIdRef.current + 1
    latestRequestIdRef.current = requestId
    activeAbortRef.current?.abort()
    const abortController = new AbortController()
    activeAbortRef.current = abortController
    setLoading(true)
    setError(null)
    
    try {
      if (view === 'day') {
        const res = await fetchWithTimeout(`/api/tasks?preset=all_buckets&tzOffsetMinutes=${tzOffsetMinutes}`, {
          signal: abortController.signal,
          timeout: NETWORK_TIMEOUT_MS
        })
        
        if (!res.ok) {
          const body = await res.json().catch(() => null) as { error?: string } | null
          const msg = body?.error || (res.status === 401 ? 'Iltimos qaytadan kiring' : `Vazifalarni yuklashda xatolik (${res.status})`)
          setError(msg)
          return
        }
        
        const data = await res.json() as { buckets?: Record<string, Task[]>; totals?: Record<string, number> }
        if (latestRequestIdRef.current !== requestId) return
        const buckets = data.buckets || {}
        const totals = data.totals || {}

        const dayColumns: TaskColumn[] = DEFAULT_DAY_COLUMNS.map((col) => {
          const bucketTasks = sortColumnTasks((buckets[col.id] || []) as Task[])
          const total = totals[col.id]
          return {
            ...col,
            tasks: bucketTasks,
            ...(typeof total === 'number' && total > bucketTasks.length ? { totalCount: total } : {}),
          }
        })

        if (customStages.length === 0) {
          setColumns(dayColumns)
          return
        }

        const sortedStages = [...customStages].sort((a, b) => a.date.localeCompare(b.date))
        const stageDates = sortedStages
          .map((stage) => parseDateInput(stage.date))
          .filter((value): value is Date => value !== null)

        if (stageDates.length === 0) {
          setColumns(dayColumns)
          return
        }

        const minDate = new Date(Math.min(...stageDates.map((date) => date.getTime())))
        const maxDate = new Date(Math.max(...stageDates.map((date) => date.getTime())))
        const rangeEnd = new Date(maxDate)
        rangeEnd.setDate(rangeEnd.getDate() + 1)

        const customRes = await fetchWithTimeout(
          `/api/tasks?from=${minDate.toISOString()}&to=${rangeEnd.toISOString()}&done=false&tzOffsetMinutes=${tzOffsetMinutes}&limit=500`,
          {
            signal: abortController.signal,
            timeout: NETWORK_TIMEOUT_MS,
          },
        )

        if (!customRes.ok) {
          setColumns(dayColumns)
          return
        }

        const customData = await customRes.json() as { tasks?: Task[] }
        if (latestRequestIdRef.current !== requestId) return
        const customTasks = customData.tasks || []
        const customTaskIds = new Set<string>()

        const customColumns: TaskColumn[] = sortedStages.map((stage) => {
          const stageTasks = sortColumnTasks(
            customTasks.filter((task) => toUserDateKey(task.dueAt, tzOffsetMinutes) === stage.date)
          )
          for (const task of stageTasks) {
            customTaskIds.add(task.id)
          }

          return {
            id: stage.id,
            title: stage.title.toUpperCase(),
            accentColor: 'border-[#FF7A3F]',
            headerTextColor: 'text-[#FF7A3F]',
            tasks: stageTasks,
          }
        })

        const filteredDefaultColumns = dayColumns.map((column) => ({
          ...column,
          tasks: column.tasks.filter((task) => !customTaskIds.has(task.id)),
        }))

        setColumns([...filteredDefaultColumns, ...customColumns])
      } else if (view === 'week') {
        const start = startOfTodayLocal()
        const end = new Date(start)
        end.setDate(end.getDate() + 7)
        
        const res = await fetchWithTimeout(`/api/tasks?from=${start.toISOString()}&to=${end.toISOString()}&tzOffsetMinutes=${tzOffsetMinutes}&limit=500`, {
          signal: abortController.signal,
          timeout: NETWORK_TIMEOUT_MS
        })
        
        if (!res.ok) {
          throw new Error('Vazifalarni yuklashda xatolik')
        }
        
        const data = await res.json() as { tasks?: Task[] }
        if (latestRequestIdRef.current !== requestId) return
        const allTasks = (data.tasks || []) as Task[]

        const weekCols: TaskColumn[] = []
        for (let i = 0; i < 7; i++) {
          const d = new Date(start)
          d.setDate(d.getDate() + i)
          const dateKey = formatDateKey(d)
          const dateStr = createColumnTitle(d)
          
          const dayTasks = sortColumnTasks(allTasks.filter(t => {
            return toUserDateKey(t.dueAt, tzOffsetMinutes) === dateKey
          }))
          
          weekCols.push({
            id: formatDateBucketId(d),
            title: dateStr,
            accentColor: i === 0 ? 'border-[#FF7A3F]' : 'border-border',
            headerTextColor: i === 0 ? 'text-[#FF7A3F]' : 'text-neutral-500 dark:text-neutral-400',
            tasks: dayTasks
          })
        }
        
        setColumns(weekCols)
      } else {
        const now = new Date()
        const monthStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0)
        const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1, 0, 0, 0, 0)

        const res = await fetchWithTimeout(
          `/api/tasks?from=${monthStart.toISOString()}&to=${monthEnd.toISOString()}&tzOffsetMinutes=${tzOffsetMinutes}&limit=500`,
          {
            signal: abortController.signal,
            timeout: NETWORK_TIMEOUT_MS,
          },
        )

        if (!res.ok) {
          throw new Error('Vazifalarni yuklashda xatolik')
        }

        const data = await res.json() as { tasks?: Task[] }
        if (latestRequestIdRef.current !== requestId) return
        const allTasks = data.tasks || []
        const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()

        const monthColumns: TaskColumn[] = []
        for (let day = 1; day <= daysInMonth; day++) {
          const currentDate = new Date(now.getFullYear(), now.getMonth(), day, 0, 0, 0, 0)
          const dateKey = formatDateKey(currentDate)
          const dayTasks = sortColumnTasks(allTasks.filter((task) => toUserDateKey(task.dueAt, tzOffsetMinutes) === dateKey))

          const isToday = dateKey === formatDateKey(startOfTodayLocal())
          monthColumns.push({
            id: formatDateBucketId(currentDate),
            title: createColumnTitle(currentDate),
            accentColor: isToday ? 'border-[#FF7A3F]' : 'border-border',
            headerTextColor: isToday ? 'text-[#FF7A3F]' : 'text-neutral-500 dark:text-neutral-400',
            tasks: dayTasks,
          })
        }

        setColumns(monthColumns)
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return // Request was cancelled, ignore
      }
      logger.error('Vazifalarni yuklashda xatolik', err, { view, tzOffsetMinutes })
      setError(err instanceof Error ? err.message : 'Vazifalarni yuklashda xatolik')
    } finally {
      if (activeAbortRef.current === abortController) {
        activeAbortRef.current = null
      }
      if (latestRequestIdRef.current === requestId) {
        setLoading(false)
      }
    }
  }, [customStages, tzOffsetMinutes, view])

  useEffect(() => {
    loadColumns()
  }, [loadColumns])

  useEffect(() => {
    return () => {
      activeAbortRef.current?.abort()
      activeAbortRef.current = null
    }
  }, [])

  return {
    columns,
    setColumns,
    loading,
    error,
    loadColumns,
    tasksById,
    findColumnId,
  }
}
