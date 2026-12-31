/**
 * Task Columns Hook
 * 
 * Vazifalar ustunlarini boshqarish uchun custom hook
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { CustomTaskStage, Task, TaskColumn, TaskView } from '../types'
import { formatUzDate } from '@/lib/shared/uz-date'
import { logger } from '@/lib/utils/logger'
import { fetchWithTimeout } from '@/lib/utils/fetchWithTimeout'
import { resolveErrorToastMessage } from '@/lib/client/error-handling'
import { applyColumnPrefs } from '../utils/columnPrefs'
import { COLUMN_PAGE_SIZE, NETWORK_TIMEOUT_MS, RANGE_MAX_PAGES, RANGE_PAGE_SIZE } from '../constants'

const LOAD_ERROR = 'Vazifalarni yuklashda xatolik'

const DEFAULT_DAY_COLUMNS: Omit<TaskColumn, 'tasks'>[] = [
  // Ustun sarlavhasiga taxminan 95px joy bor: uzunroq nom kesilib qoladi
  { id: 'overdue', title: 'KECHIKKAN',accentColor: 'bg-red-400/75', headerTextColor: 'text-red-600' },
  { id: 'today', title: 'BUGUN', accentColor: 'bg-green-400/75', headerTextColor: 'text-green-600' },
  { id: 'tomorrow', title: 'ERTAGA', accentColor: 'bg-gray-400/75', headerTextColor: 'text-neutral-500 dark:text-neutral-400' },
  { id: 'next_week', title: 'HAFTA ICHIDA', accentColor: 'bg-gray-400/75', headerTextColor: 'text-neutral-500 dark:text-neutral-400' },
  { id: 'later', title: 'KEYINROQ', accentColor: 'bg-gray-400/75', headerTextColor: 'text-neutral-500 dark:text-neutral-400' },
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
  return formatUzDate(date, { weekday: true }).toUpperCase()
}

async function requestTasks<T>(query: string, signal?: AbortSignal): Promise<T> {
  const res = await fetchWithTimeout(`/api/tasks?${query}`, { signal, timeout: NETWORK_TIMEOUT_MS })
  if (!res.ok) {
    const body = await res.json().catch(() => null) as { error?: string } | null
    throw new Error(body?.error || (res.status === 401 ? 'Iltimos qaytadan kiring' : `${LOAD_ERROR} (${res.status})`))
  }
  return await res.json() as T
}

/** Oraliqdagi vazifalar: `truncated` — sahifalar chegarasidan ortig'i yuklanmadi */
async function requestTaskRange(
  from: Date,
  to: Date,
  signal: AbortSignal
): Promise<{ tasks: Task[]; truncated: boolean }> {
  const tasks = new Map<string, Task>()
  let hasMore = true
  for (let page = 0; hasMore && page < RANGE_MAX_PAGES; page++) {
    const data = await requestTasks<{ tasks?: Task[]; hasMore?: boolean }>(
      `from=${from.toISOString()}&to=${to.toISOString()}&done=false&limit=${RANGE_PAGE_SIZE}&offset=${page * RANGE_PAGE_SIZE}`,
      signal
    )
    for (const task of data.tasks ?? []) tasks.set(task.id, task)
    hasMore = Boolean(data.hasMore)
  }
  return { tasks: [...tasks.values()], truncated: hasMore }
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
  /** Shu ko'rinish hali biror marta yuklanmagan. Keyingi yangilanishlarda taxta ekranda qoladi */
  firstLoading: boolean
  error: string | null
  /** Oraliqdagi vazifalar juda ko'p — hammasi yuklanmadi */
  truncated: boolean
  /** `quiet` — fondagi yangilanish: sarlavhada yuklanish ko'rsatilmaydi */
  loadColumns: (quiet?: boolean) => Promise<void>
  /** Ustunning serverda qolgan vazifalaridan keyingi sahifani yuklaydi */
  loadMoreTasks: (columnId: string) => Promise<void>
  loadingMoreColumnId: string | null
  tasksById: Map<string, Task>
  findColumnId: (id: string) => string | undefined
}

export function useTaskColumns({ view, tzOffsetMinutes, customStages }: UseTaskColumnsProps): UseTaskColumnsReturn {
  const [columns, setColumns] = useState<TaskColumn[]>(() => 
    DEFAULT_DAY_COLUMNS.map((col) => ({ ...col, tasks: [] }))
  )
  const [loading, setLoading] = useState(true)
  const [loadedView, setLoadedView] = useState<TaskView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [truncated, setTruncated] = useState(false)
  const [loadingMoreColumnId, setLoadingMoreColumnId] = useState<string | null>(null)
  const activeAbortRef = useRef<AbortController | null>(null)
  const latestRequestIdRef = useRef(0)
  // Har bir bucket'dan nechta vazifa olingani (custom ustunga o'tganlari bilan) — keyingi sahifa offset'i
  const loadedCountsRef = useRef<Record<string, number>>({})

  // Ko'rinish yoki bosqichlar almashsa pastdagi effekt qayta yuklaydi
  const [requested, setRequested] = useState({ view, customStages })
  if (requested.view !== view || requested.customStages !== customStages) {
    setRequested({ view, customStages })
    setLoading(true)
    setError(null)
  }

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

  const fetchColumns = useCallback(async () => {
    const requestId = latestRequestIdRef.current + 1
    latestRequestIdRef.current = requestId
    activeAbortRef.current?.abort()
    const abortController = new AbortController()
    activeAbortRef.current = abortController
    const showColumns = (next: TaskColumn[], nextTruncated: boolean) => {
      setColumns(next)
      setTruncated(nextTruncated)
      setLoadedView(view)
    }
    const showLoadError = (err: unknown) => setError(resolveErrorToastMessage(err, LOAD_ERROR))

    try {
      if (view === 'day') {
        const data = await requestTasks<{ buckets?: Record<string, Task[]>; totals?: Record<string, number> }>(
          'preset=all_buckets',
          abortController.signal
        )
        if (latestRequestIdRef.current !== requestId) return
        const buckets = data.buckets || {}
        const totals = data.totals || {}

        const dayColumns: TaskColumn[] = DEFAULT_DAY_COLUMNS.map((col) => {
          const bucketTasks = sortColumnTasks(buckets[col.id] || [])
          const unloadedCount = (totals[col.id] ?? 0) - bucketTasks.length
          return {
            ...col,
            tasks: bucketTasks,
            ...(unloadedCount > 0 ? { unloadedCount } : {}),
          }
        })
        loadedCountsRef.current = Object.fromEntries(dayColumns.map((col) => [col.id, col.tasks.length]))

        if (customStages.length === 0) {
          showColumns(applyColumnPrefs(dayColumns), false)
          return
        }

        const sortedStages = [...customStages].sort((a, b) => a.date.localeCompare(b.date))
        const stageDates = sortedStages
          .map((stage) => parseDateInput(stage.date))
          .filter((value): value is Date => value !== null)

        if (stageDates.length === 0) {
          showColumns(applyColumnPrefs(dayColumns), false)
          return
        }

        const minDate = new Date(Math.min(...stageDates.map((date) => date.getTime())))
        const maxDate = new Date(Math.max(...stageDates.map((date) => date.getTime())))
        const rangeEnd = new Date(maxDate)
        rangeEnd.setDate(rangeEnd.getDate() + 1)

        let customTasks: Task[]
        let customTruncated = false
        try {
          const range = await requestTaskRange(minDate, rangeEnd, abortController.signal)
          if (latestRequestIdRef.current !== requestId) return
          customTasks = range.tasks
          customTruncated = range.truncated
        } catch (err) {
          if (abortController.signal.aborted) return
          logger.error('Custom bosqich vazifalarini yuklashda xatolik', err)
          showLoadError(err)
          // Custom ustunlar yo'qolib qolmasin — allaqachon yuklangan vazifalardan to'ldiriladi
          customTasks = dayColumns.flatMap((column) => column.tasks)
        }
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

        showColumns(applyColumnPrefs([...filteredDefaultColumns, ...customColumns]), customTruncated)
      } else if (view === 'week') {
        const start = startOfTodayLocal()
        const end = new Date(start)
        end.setDate(end.getDate() + 7)
        
        const range = await requestTaskRange(start, end, abortController.signal)
        if (latestRequestIdRef.current !== requestId) return
        const allTasks = range.tasks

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
        
        showColumns(weekCols, range.truncated)
      } else {
        const now = new Date()
        const monthStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0)
        const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1, 0, 0, 0, 0)

        const range = await requestTaskRange(monthStart, monthEnd, abortController.signal)
        if (latestRequestIdRef.current !== requestId) return
        const allTasks = range.tasks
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

        showColumns(monthColumns, range.truncated)
      }
    } catch (err) {
      // Bekor qilingan yoki eskirgan so'rovning xatosi yangi ma'lumot ustida ko'rsatilmaydi
      if (abortController.signal.aborted) return
      logger.error(LOAD_ERROR, err, { view, tzOffsetMinutes })
      showLoadError(err)
    } finally {
      if (activeAbortRef.current === abortController) {
        activeAbortRef.current = null
      }
      if (latestRequestIdRef.current === requestId) {
        setLoading(false)
      }
    }
  }, [customStages, tzOffsetMinutes, view])

  // Vazifa amali tugaguncha ko'rinish almashishi mumkin: eski ko'rinish emas, joriysi yuklanadi
  const currentFetchRef = useRef(fetchColumns)
  const loadColumns = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true)
    setError(null)
    await currentFetchRef.current()
  }, [])

  const loadMoreTasks = useCallback(async (columnId: string) => {
    const requestId = latestRequestIdRef.current
    const offset = loadedCountsRef.current[columnId] ?? 0
    setLoadingMoreColumnId(columnId)
    try {
      const data = await requestTasks<{ tasks?: Task[]; hasMore?: boolean }>(
        `preset=${columnId}&done=false&limit=${COLUMN_PAGE_SIZE}&offset=${offset}`
      )
      // Shu orada taxta qayta yuklangan yoki shu sahifa qo'shib bo'lingan bo'lsa, bu javob eskirgan
      if (latestRequestIdRef.current !== requestId || (loadedCountsRef.current[columnId] ?? 0) !== offset) return
      const page = data.tasks ?? []
      loadedCountsRef.current[columnId] = offset + page.length
      setColumns((current) => {
        const shownIds = new Set(current.flatMap((column) => column.tasks.map((task) => task.id)))
        const added = page.filter((task) => !shownIds.has(task.id))
        return current.map((column) =>
          column.id === columnId
            ? {
                ...column,
                // Qo'lda qo'yilgan tartib buzilmasin — keyingi sahifa oxiriga qo'shiladi
                tasks: [...column.tasks, ...sortColumnTasks(added)],
                unloadedCount: data.hasMore ? Math.max(1, (column.unloadedCount ?? 0) - page.length) : undefined,
              }
            : column
        )
      })
    } catch (err) {
      if (latestRequestIdRef.current !== requestId) return
      logger.error("Vazifalarni qo'shimcha yuklashda xatolik", err, { columnId, offset })
      toast.error(resolveErrorToastMessage(err, LOAD_ERROR))
    } finally {
      setLoadingMoreColumnId((current) => (current === columnId ? null : current))
    }
  }, [])

  useEffect(() => {
    currentFetchRef.current = fetchColumns
    void fetchColumns()
  }, [fetchColumns])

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
    firstLoading: loadedView !== view && !error,
    error,
    truncated,
    loadColumns,
    loadMoreTasks,
    loadingMoreColumnId,
    tasksById,
    findColumnId,
  }
}
