/**
 * Task Filters Hook
 * 
 * Vazifalarni filtrlash uchun custom hook
 */

import { useEffect, useMemo, useState } from 'react'
import type { Task, TaskColumn } from '../types'
import { FILTER_DEBOUNCE_DELAY_MS } from '../constants'

interface UseTaskFiltersReturn {
  filterText: string
  setFilterText: (text: string) => void
  debouncedFilter: string
  filteredColumns: TaskColumn[]
  filteredDoneTasks: Task[]
}

// Optimized: Pre-compute search text for each task
interface TaskWithSearchText extends Task {
  _searchText: string
}

function createSearchableTask(task: Task): TaskWithSearchText {
  const searchParts = [
    task.title,
    task.description,
    task.contact?.name,
    task.deal?.title,
    task.owner?.name,
    task.type
  ].filter(Boolean)
  
  return {
    ...task,
    _searchText: searchParts.join(' ').toLowerCase()
  }
}

function filterTask(task: TaskWithSearchText, lowerFilter: string): boolean {
  return task._searchText.includes(lowerFilter)
}

export function useTaskFilters(
  columns: TaskColumn[],
  doneTasks: Task[]
): UseTaskFiltersReturn {
  const [filterText, setFilterText] = useState('')
  const [debouncedFilter, setDebouncedFilter] = useState('')

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedFilter(filterText)
    }, FILTER_DEBOUNCE_DELAY_MS)
    
    return () => clearTimeout(timer)
  }, [filterText])

  // Memoize searchable tasks
  const searchableColumns = useMemo(() => 
    columns.map(col => ({
      ...col,
      tasks: col.tasks.map(createSearchableTask)
    })),
    [columns]
  )

  const searchableDoneTasks = useMemo(() => 
    doneTasks.map(createSearchableTask),
    [doneTasks]
  )

  const filteredColumns = useMemo(() => {
    if (!debouncedFilter.trim()) return columns
    
    const lowerFilter = debouncedFilter.toLowerCase().trim()
    return searchableColumns.map((col) => ({
      ...col,
      tasks: col.tasks.filter((task) => filterTask(task, lowerFilter)),
    }))
  }, [searchableColumns, debouncedFilter, columns])

  const filteredDoneTasks = useMemo(() => {
    if (!debouncedFilter.trim()) return doneTasks
    
    const lowerFilter = debouncedFilter.toLowerCase().trim()
    return searchableDoneTasks.filter((task) => filterTask(task, lowerFilter))
  }, [searchableDoneTasks, debouncedFilter, doneTasks])

  return {
    filterText,
    setFilterText,
    debouncedFilter,
    filteredColumns,
    filteredDoneTasks,
  }
}
