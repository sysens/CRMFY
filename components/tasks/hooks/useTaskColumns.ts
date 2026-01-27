/**
 * Task Columns Hook
 * 
 * Vazifalar ustunlarini boshqarish uchun custom hook
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Task, TaskColumn } from '../types'
import { logger } from '@/lib/utils/logger'
import { fetchWithTimeout } from '@/lib/utils/fetchWithTimeout'
import { NETWORK_TIMEOUT_MS } from '../constants'

const baseColumns: Omit<TaskColumn, 'tasks'>[] = [
  { id: 'overdue', title: 'MUDDATI O\'TGAN VAZIFALAR', accentColor: 'border-red-500', headerTextColor: 'text-red-600' },
  { id: 'today', title: 'BUGUNGI VAZIFALAR', accentColor: 'border-green-500', headerTextColor: 'text-green-600' },
  { id: 'tomorrow', title: 'ERTAGI VAZIFALAR', accentColor: 'border-border', headerTextColor: 'text-muted-foreground' },
  { id: 'next_week', title: 'KELGUSI HAFTADAGI VAZIFALAR', accentColor: 'border-border', headerTextColor: 'text-muted-foreground' },
]

function startOfToday() {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d
}

interface UseTaskColumnsProps {
  view: 'day' | 'week'
  tzOffsetMinutes: number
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

export function useTaskColumns({ view, tzOffsetMinutes }: UseTaskColumnsProps): UseTaskColumnsReturn {
  const [columns, setColumns] = useState<TaskColumn[]>(() => 
    baseColumns.map((col) => ({ ...col, tasks: [] }))
  )
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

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
    let abortController: AbortController | null = new AbortController()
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
        
        const data = await res.json() as { buckets?: Record<string, Task[]> }
        const buckets = data.buckets || {}

        setColumns(
          baseColumns.map((col) => ({
            ...col,
            tasks: (buckets[col.id] || []) as Task[],
          })),
        )
      } else {
        // Week View
        const start = startOfToday()
        const end = new Date(start)
        end.setDate(end.getDate() + 7)
        
        const res = await fetchWithTimeout(`/api/tasks?from=${start.toISOString()}&to=${end.toISOString()}&tzOffsetMinutes=${tzOffsetMinutes}`, {
          signal: abortController.signal,
          timeout: NETWORK_TIMEOUT_MS
        })
        
        if (!res.ok) {
          throw new Error('Vazifalarni yuklashda xatolik')
        }
        
        const data = await res.json() as { tasks?: Task[] }
        const allTasks = (data.tasks || []) as Task[]

        const weekCols: TaskColumn[] = []
        for (let i = 0; i < 7; i++) {
          const d = new Date(start)
          d.setDate(d.getDate() + i)
          const dateStr = d.toLocaleDateString('uz-UZ', { weekday: 'short', month: 'short', day: 'numeric' })
          
          const dayTasks = allTasks.filter(t => {
            const due = new Date(t.dueAt)
            return due.getDate() === d.getDate() && 
                   due.getMonth() === d.getMonth() && 
                   due.getFullYear() === d.getFullYear()
          })
          
          weekCols.push({
            id: `day-${i}`,
            title: dateStr.toUpperCase(),
            accentColor: i === 0 ? 'border-blue-500' : 'border-border',
            headerTextColor: i === 0 ? 'text-blue-600' : 'text-muted-foreground',
            tasks: dayTasks
          })
        }
        
        setColumns(weekCols)
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        return // Request was cancelled, ignore
      }
      logger.error('Vazifalarni yuklashda xatolik', err, { view, tzOffsetMinutes })
      setError(err instanceof Error ? err.message : 'Vazifalarni yuklashda xatolik')
    } finally {
      setLoading(false)
      abortController = null
    }
  }, [tzOffsetMinutes, view])

  useEffect(() => {
    loadColumns()
  }, [loadColumns])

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
