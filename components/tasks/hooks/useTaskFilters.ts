/**
 * Task Filters Hook
 * 
 * Vazifalarni filtrlash uchun custom hook
 */

import { useEffect, useMemo, useState } from 'react'
import type { Task, TaskColumn, TaskOwnershipFilter } from '../types'
import { FILTER_DEBOUNCE_DELAY_MS, TASK_TYPE_LABELS } from '../constants'

interface UseTaskFiltersReturn {
  filterText: string
  setFilterText: (text: string) => void
  ownershipFilter: TaskOwnershipFilter
  setOwnershipFilter: (filter: TaskOwnershipFilter) => void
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
    task.lead?.name,
    task.lead?.title,
    task.owner?.name,
    ...(task.assignees ?? []).map((assignee) => assignee.name),
    TASK_TYPE_LABELS[task.type]
  ].filter(Boolean)
  
  return {
    ...task,
    _searchText: searchParts.join(' ').toLowerCase()
  }
}

function filterTask(task: TaskWithSearchText, lowerFilter: string): boolean {
  return task._searchText.includes(lowerFilter)
}

/** Egalik filtri: mas'ul (owner) va ijrochilar (assignees) bo'yicha */
export function matchesOwnershipFilter(
  task: Task,
  filter: TaskOwnershipFilter,
  currentUserId: string | null
): boolean {
  if (filter === 'all' || !currentUserId) return true
  const ownerId = task.owner?.id ?? task.ownerId ?? null
  const assigneeIds = (task.assignees ?? []).map((assignee) => assignee.id)
  if (filter === 'mine') return ownerId === currentUserId
  if (filter === 'assigned_to_me') return assigneeIds.includes(currentUserId) && ownerId !== currentUserId
  // delegated: men mas'ulman va boshqa xodimlarga biriktirganman
  return ownerId === currentUserId && assigneeIds.some((id) => id !== currentUserId)
}

export function useTaskFilters(
  columns: TaskColumn[],
  doneTasks: Task[],
  currentUserId: string | null = null
): UseTaskFiltersReturn {
  const [filterText, setFilterText] = useState('')
  const [debouncedFilter, setDebouncedFilter] = useState('')
  const [ownershipFilter, setOwnershipFilter] = useState<TaskOwnershipFilter>('all')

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
    const lowerFilter = debouncedFilter.toLowerCase().trim()
    if (!lowerFilter && ownershipFilter === 'all') return columns
    
    return searchableColumns.map((col) => ({
      ...col,
      tasks: col.tasks.filter(
        (task) =>
          (!lowerFilter || filterTask(task, lowerFilter)) &&
          matchesOwnershipFilter(task, ownershipFilter, currentUserId)
      ),
    }))
  }, [searchableColumns, debouncedFilter, columns, ownershipFilter, currentUserId])

  const filteredDoneTasks = useMemo(() => {
    const lowerFilter = debouncedFilter.toLowerCase().trim()
    if (!lowerFilter && ownershipFilter === 'all') return doneTasks
    
    return searchableDoneTasks.filter(
      (task) =>
        (!lowerFilter || filterTask(task, lowerFilter)) &&
        matchesOwnershipFilter(task, ownershipFilter, currentUserId)
    )
  }, [searchableDoneTasks, debouncedFilter, doneTasks, ownershipFilter, currentUserId])

  return {
    filterText,
    setFilterText,
    ownershipFilter,
    setOwnershipFilter,
    debouncedFilter,
    filteredColumns,
    filteredDoneTasks,
  }
}
