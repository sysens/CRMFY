/**
 * Bulk Actions Hook
 * 
 * Ko'plab vazifalarni bir vaqtda boshqarish uchun custom hook
 */

import { useState } from 'react'
import { toast } from 'sonner'
import type { TaskColumn } from '../types'
import { logger } from '@/lib/utils/logger'
import { fetchWithCsrfTimeout } from '@/lib/utils/fetchWithCsrfTimeout'
import { NETWORK_TIMEOUT_MS } from '../constants'

interface UseBulkActionsProps {
  loadColumns: () => Promise<void>
  loadDoneTasks?: () => Promise<void>
  showDone?: boolean
  columns?: TaskColumn[]
  setColumns?: React.Dispatch<React.SetStateAction<TaskColumn[]>>
}

interface UseBulkActionsReturn {
  selectedTaskIds: string[]
  setSelectedTaskIds: React.Dispatch<React.SetStateAction<string[]>>
  isBulkLoading: boolean
  toggleTaskSelection: (id: string) => void
  handleBulkComplete: () => Promise<void>
  handleBulkDelete: () => void
  showDeleteConfirm: boolean
  setShowDeleteConfirm: React.Dispatch<React.SetStateAction<boolean>>
  confirmBulkDelete: () => Promise<void>
}

/** Server haqiqatda o'zgartirgan vazifalar soni (allaqachon bajarilganlar hisobga kirmaydi) */
async function readChangedCount(res: Response, fallback: number): Promise<number> {
  const body = (await res.json().catch(() => null)) as { count?: number } | null
  return body?.count ?? fallback
}

export function useBulkActions({
  loadColumns, 
  loadDoneTasks,
  showDone,
  columns,
  setColumns
}: UseBulkActionsProps): UseBulkActionsReturn {
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([])
  const [isBulkLoading, setIsBulkLoading] = useState(false)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)

  // Taxtadan ketgan (bajarilgan, o'chirilgan) vazifa tanlovda qolsa, umumiy amal unga ham tegadi yoki 404 beradi
  const [prunedColumns, setPrunedColumns] = useState(columns)
  if (columns && columns !== prunedColumns) {
    setPrunedColumns(columns)
    const shownIds = new Set(columns.flatMap((column) => column.tasks.map((task) => task.id)))
    setSelectedTaskIds((prev) => (prev.every((id) => shownIds.has(id)) ? prev : prev.filter((id) => shownIds.has(id))))
  }

  const toggleTaskSelection = (id: string) => {
    setSelectedTaskIds(prev => 
      prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
    )
  }

  const handleBulkComplete = async () => {
    if (selectedTaskIds.length === 0) return
    
    const previousState = columns ? [...columns] : null
    
    // Optimistic update
    if (columns && setColumns) {
      setColumns(prev => prev.map(col => ({
        ...col,
        tasks: col.tasks.filter(t => !selectedTaskIds.includes(t.id))
      })))
      setSelectedTaskIds([])
    }
    
    setIsBulkLoading(true)
    try {
      const res = await fetchWithCsrfTimeout('/api/tasks/bulk', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: selectedTaskIds, done: true }),
        timeout: NETWORK_TIMEOUT_MS
      })
      
      if (!res.ok) {
        // Rollback on error
        if (previousState && setColumns) {
          setColumns(previousState)
          setSelectedTaskIds(selectedTaskIds)
        }
        
        if (res.status === 401) {
          toast.error('Sessiya tugadi. Iltimos qaytadan kiring.')
        } else {
          const error = await res.json().catch(() => ({ error: '' }))
          const msg = (error as { error?: string })?.error || 'Vazifalarni bajarishda xatolik'
          toast.error(msg)
        }
        return
      }
      
      const count = await readChangedCount(res, selectedTaskIds.length)
      // Confirm with server data
      await loadColumns()
      if (showDone && loadDoneTasks) {
        await loadDoneTasks()
      }
      toast.success(`${count} ta vazifa bajarildi`)
    } catch (err) {
      // Rollback on error
      if (previousState && setColumns) {
        setColumns(previousState)
        setSelectedTaskIds(selectedTaskIds)
      }
      
      logger.error('Vazifalarni bajarishda xatolik', err, { selectedTaskIds })
      if (err instanceof TypeError) {
        toast.error('Internet aloqasi yo\'q. Iltimos qaytadan urinib ko\'ring.')
      } else {
        toast.error('Vazifalarni bajarishda xatolik')
      }
    } finally {
      setIsBulkLoading(false)
    }
  }

  const confirmBulkDelete = async () => {
    if (selectedTaskIds.length === 0) return
    
    const previousState = columns ? [...columns] : null
    
    // Optimistic update
    if (columns && setColumns) {
      setColumns(prev => prev.map(col => ({
        ...col,
        tasks: col.tasks.filter(t => !selectedTaskIds.includes(t.id))
      })))
      setSelectedTaskIds([])
    }
    
    setIsBulkLoading(true)
    try {
      const res = await fetchWithCsrfTimeout('/api/tasks/bulk', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: selectedTaskIds }),
        timeout: NETWORK_TIMEOUT_MS
      })
      
      if (!res.ok) {
        // Rollback on error
        if (previousState && setColumns) {
          setColumns(previousState)
          setSelectedTaskIds(selectedTaskIds)
        }
        
        if (res.status === 401) {
          toast.error('Sessiya tugadi. Iltimos qaytadan kiring.')
        } else {
          const error = await res.json().catch(() => ({ error: '' }))
          const msg = (error as { error?: string })?.error || 'Vazifalarni o\'chirishda xatolik'
          toast.error(msg)
        }
        return
      }
      
      const count = await readChangedCount(res, selectedTaskIds.length)
      // Confirm with server data
      await loadColumns()
      if (showDone && loadDoneTasks) {
        await loadDoneTasks()
      }
      toast.success(`${count} ta vazifa o'chirildi`)
      setShowDeleteConfirm(false)
    } catch (err) {
      // Rollback on error
      if (previousState && setColumns) {
        setColumns(previousState)
        setSelectedTaskIds(selectedTaskIds)
      }
      
      logger.error('Vazifalarni o\'chirishda xatolik', err, { selectedTaskIds })
      if (err instanceof TypeError) {
        toast.error('Internet aloqasi yo\'q. Iltimos qaytadan urinib ko\'ring.')
      } else {
        toast.error('Vazifalarni o\'chirishda xatolik yuz berdi.')
      }
    } finally {
      setIsBulkLoading(false)
    }
  }

  const handleBulkDelete = () => {
    if (selectedTaskIds.length === 0) return
    setShowDeleteConfirm(true)
  }

  return {
    selectedTaskIds,
    setSelectedTaskIds,
    isBulkLoading,
    toggleTaskSelection,
    handleBulkComplete,
    handleBulkDelete,
    showDeleteConfirm,
    setShowDeleteConfirm,
    confirmBulkDelete,
  }
}
