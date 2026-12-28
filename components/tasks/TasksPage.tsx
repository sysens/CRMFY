/**
 * Tasks Page - Refactored Version
 * 
 * Modular struktura bilan qayta yozilgan vazifalar sahifasi
 * Clean Architecture tamoyillariga rioya qilgan holda
 */

'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import useSWR from 'swr'
import { Card } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { ME_SWR_KEY } from '@/lib/client/hooks/use-workspace-settings'

// Hooks
import { useTaskColumns } from './hooks/useTaskColumns'
import { useTaskForm } from './hooks/useTaskForm'
import { useTaskFilters } from './hooks/useTaskFilters'
import { useTaskActions } from './hooks/useTaskActions'
import { useDoneTasks } from './hooks/useDoneTasks'
import { useBulkActions } from './hooks/useBulkActions'
import { useTaskCustomStages } from './hooks/useTaskCustomStages'
import { KEYBOARD_SHORTCUTS } from './constants'
import type { TaskView } from './types'

// Components
import { TaskHeader } from './components/TaskHeader'
import { BulkActionsBar } from './components/BulkActionsBar'
import { TaskCreateForm } from './components/TaskCreateForm'
import { TaskColumns } from './components/TaskColumns'
import { TaskDoneList } from './components/TaskDoneList'
import { TaskErrorBoundary } from './components/TaskErrorBoundary'
import { TaskColumnsSkeletonLoader } from './components/TaskColumnSkeleton'
import { ConfirmDialog } from './components/ConfirmDialog'

const meFetcher = (url: string) =>
  fetch(url, { credentials: 'include' }).then((res) =>
    res.ok ? res.json() : Promise.reject(new Error('Not ok'))
  )

/** Joriy foydalanuvchi id'si (`/api/me` SWR kaliti boshqa hook'lar bilan bo'lishiladi) */
function useCurrentUserId(): string | null {
  const { data } = useSWR<{ user?: { id?: string } }>(ME_SWR_KEY, meFetcher, { revalidateOnFocus: false })
  return data?.user?.id ?? null
}

const TasksPageInner = () => {
  const searchParams = useSearchParams()
  const highlightId = searchParams?.get('id') ?? null
  const tzOffsetMinutes = useMemo(() => new Date().getTimezoneOffset(), [])
  
  // State
  const [view, setView] = useState<TaskView>('day')
  const [showCreate, setShowCreate] = useState(false)
  const [showDone, setShowDone] = useState(false)
  const { customStages, addCustomStage, removeCustomStage } = useTaskCustomStages()

  // Custom Hooks
  const {
    columns,
    setColumns,
    loading,
    error,
    loadColumns,
    tasksById,
    findColumnId,
  } = useTaskColumns({ view, tzOffsetMinutes, customStages })

  const { doneTasks, loadingDone, hasMoreDone, loadDoneTasks, loadMoreDoneTasks } = useDoneTasks(tzOffsetMinutes)

  const { form, setForm, saving, handleCreate, resetForm } = useTaskForm()

  const currentUserId = useCurrentUserId()
  const {
    filterText,
    setFilterText,
    ownershipFilter,
    setOwnershipFilter,
    filteredColumns,
    filteredDoneTasks,
  } = useTaskFilters(columns, doneTasks, currentUserId)
  const { handleCompleteToggle, handleDelete, handleUpdate } = useTaskActions({
    loadColumns,
    loadDoneTasks,
    showDone,
  })

  const {
    selectedTaskIds,
    setSelectedTaskIds,
    isBulkLoading,
    toggleTaskSelection,
    handleBulkComplete,
    handleBulkDelete,
    showDeleteConfirm,
    setShowDeleteConfirm,
    confirmBulkDelete,
  } = useBulkActions({ 
    loadColumns,
    loadDoneTasks,
    showDone,
    columns,
    setColumns
  })

  // Keyboard shortcuts
  useEffect(() => {
    // SSR safe check
    if (typeof window === 'undefined') return

    const handleKeyDown = (e: KeyboardEvent) => {
      // Ctrl/Cmd + N: Yangi vazifa
      if ((e.ctrlKey || e.metaKey) && e.key === KEYBOARD_SHORTCUTS.NEW_TASK) {
        e.preventDefault()
        setShowCreate(prev => !prev)
      }
      
      // Ctrl/Cmd + F: Filter'ga focus
      if ((e.ctrlKey || e.metaKey) && e.key === KEYBOARD_SHORTCUTS.SEARCH) {
        e.preventDefault()
        const filterInput = document.querySelector('input[aria-label="Vazifalarni qidirish"]') as HTMLInputElement
        filterInput?.focus()
      }
      
      // Ctrl/Cmd + D: Bajarilganlarni ko'rsatish/berkitish
      if ((e.ctrlKey || e.metaKey) && e.key === KEYBOARD_SHORTCUTS.TOGGLE_DONE) {
        e.preventDefault()
        setShowDone(prev => {
          if (!prev) loadDoneTasks()
          return !prev
        })
      }
      
      // Escape: Formalarni yopish
      if (e.key === KEYBOARD_SHORTCUTS.CANCEL) {
        if (showCreate) {
          setShowCreate(false)
          resetForm()
        }
        if (selectedTaskIds.length > 0) {
          setSelectedTaskIds([])
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [showCreate, selectedTaskIds.length, resetForm, setSelectedTaskIds, loadDoneTasks])

  // Computed values
  const totalTasks = filteredColumns.reduce((sum, c) => sum + c.tasks.length, 0)

  // Handlers
  const handleViewChange = useCallback((nextView: TaskView) => {
    setSelectedTaskIds([])
    setView(nextView)
  }, [setSelectedTaskIds])

  const handleCreateSubmit = useCallback(async (e: React.FormEvent) => {
    await handleCreate(e, async () => {
      setShowCreate(false)
      await loadColumns()
    })
  }, [handleCreate, loadColumns])

  return (
    <Card
      className={cn(
        'h-full flex flex-col overflow-hidden rounded-2xl border border-border/70 bg-neutral-50/60 dark:bg-neutral-900/60 pt-0 shadow-sm backdrop-blur-xl',
        showCreate ? 'overflow-visible' : 'overflow-hidden'
      )}
    >
      <TaskHeader
        view={view}
        setView={handleViewChange}
        filterText={filterText}
        setFilterText={setFilterText}
        totalTasks={totalTasks}
        loading={loading}
        showDone={showDone}
        setShowDone={setShowDone}
        onShowCreate={() => setShowCreate((v) => !v)}
        onLoadDoneTasks={loadDoneTasks}
        customStages={customStages}
        onAddCustomStage={addCustomStage}
        onRemoveCustomStage={removeCustomStage}
        ownershipFilter={ownershipFilter}
        onOwnershipFilterChange={setOwnershipFilter}
      />

      {error && (
        <div className="px-4 py-2 bg-destructive/10 text-destructive text-xs border-b border-destructive/20">
          {error}
        </div>
      )}

      <BulkActionsBar
        selectedCount={selectedTaskIds.length}
        isBulkLoading={isBulkLoading}
        onBulkComplete={handleBulkComplete}
        onBulkDelete={handleBulkDelete}
        onClearSelection={() => setSelectedTaskIds([])}
      />

      {showCreate && (
        <TaskCreateForm
          form={form}
          setForm={setForm}
          saving={saving}
          onSubmit={handleCreateSubmit}
          onCancel={() => {
            setShowCreate(false)
            resetForm()
          }}
        />
      )}

      {loading ? (
        <TaskColumnsSkeletonLoader view={view} />
      ) : (
        <TaskColumns
          columns={filteredColumns}
          setColumns={setColumns}
          tasksById={tasksById}
          findColumnId={findColumnId}
          onCompleteToggle={handleCompleteToggle}
          onDelete={handleDelete}
          onUpdate={handleUpdate}
          selectedTaskIds={selectedTaskIds}
          onSelectToggle={toggleTaskSelection}
          highlightId={highlightId}
          onLoadColumns={loadColumns}
        />
      )}

      {showDone && (
        <TaskDoneList
          tasks={filteredDoneTasks}
          loading={loadingDone}
          hasMore={hasMoreDone}
          onLoadMore={() => void loadMoreDoneTasks()}
          onCompleteToggle={handleCompleteToggle}
          onDelete={handleDelete}
        />
      )}

      <ConfirmDialog
        open={showDeleteConfirm}
        onOpenChange={setShowDeleteConfirm}
        title="Vazifalarni o'chirish"
        description={`${selectedTaskIds.length} ta vazifani o'chirishni xohlaysizmi? Bu amalni bekor qilib bo'lmaydi.`}
        confirmText="O'chirish"
        cancelText="Bekor qilish"
        onConfirm={confirmBulkDelete}
        variant="destructive"
      />
    </Card>
  )
}

export const TasksPage = () => {
  return (
    <React.Suspense fallback={<Card className="h-full flex flex-col overflow-visible border-border"><TaskColumnsSkeletonLoader view="day" /></Card>}>
      <TaskErrorBoundary>
        <TasksPageInner />
      </TaskErrorBoundary>
    </React.Suspense>
  )
}
