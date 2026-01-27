/**
 * Tasks Page - Refactored Version
 * 
 * Modular struktura bilan qayta yozilgan vazifalar sahifasi
 * Clean Architecture tamoyillariga rioya qilgan holda
 */

'use client'

import React, { useEffect, useMemo, useState, useCallback } from 'react'
import { useSearchParams } from 'next/navigation'
import { Card } from '@/components/ui/card'

// Hooks
import { useTaskColumns } from './hooks/useTaskColumns'
import { useTaskForm } from './hooks/useTaskForm'
import { useTaskFilters } from './hooks/useTaskFilters'
import { useTaskActions } from './hooks/useTaskActions'
import { useDoneTasks } from './hooks/useDoneTasks'
import { useBulkActions } from './hooks/useBulkActions'
import { KEYBOARD_SHORTCUTS } from './constants'

// Components
import { TaskHeader } from './components/TaskHeader'
import { BulkActionsBar } from './components/BulkActionsBar'
import { TaskCreateForm } from './components/TaskCreateForm'
import { TaskColumns } from './components/TaskColumns'
import { TaskDoneList } from './components/TaskDoneList'
import { TaskErrorBoundary } from './components/TaskErrorBoundary'
import { TaskColumnsSkeletonLoader } from './components/TaskColumnSkeleton'
import { ConfirmDialog } from './components/ConfirmDialog'

const TasksPageInner = () => {
  const searchParams = useSearchParams()
  const highlightId = searchParams.get('id')
  const tzOffsetMinutes = useMemo(() => new Date().getTimezoneOffset(), [])
  
  // State
  const [view, setView] = useState<'day' | 'week'>('day')
  const [showCreate, setShowCreate] = useState(false)
  const [showDone, setShowDone] = useState(false)

  // Custom Hooks
  const {
    columns,
    setColumns,
    loading,
    error,
    loadColumns,
    tasksById,
    findColumnId,
  } = useTaskColumns({ view, tzOffsetMinutes })

  const { doneTasks, loadingDone, loadDoneTasks } = useDoneTasks(tzOffsetMinutes)

  const { form, setForm, saving, handleCreate, resetForm } = useTaskForm()

  const { filterText, setFilterText, filteredColumns, filteredDoneTasks } = useTaskFilters(
    columns,
    doneTasks
  )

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

  // Clear selection when view changes
  useEffect(() => {
    setSelectedTaskIds([])
  }, [view]) // Fixed: Removed setSelectedTaskIds from dependencies to prevent memory leak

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
  const handleCreateSubmit = useCallback(async (e: React.FormEvent) => {
    await handleCreate(e, async () => {
      setShowCreate(false)
      await loadColumns()
    })
  }, [handleCreate, loadColumns])

  return (
    <Card className="h-full flex flex-col overflow-hidden border-border bg-background">
      <TaskHeader
        view={view}
        setView={setView}
        filterText={filterText}
        setFilterText={setFilterText}
        totalTasks={totalTasks}
        loading={loading}
        showDone={showDone}
        setShowDone={setShowDone}
        onShowCreate={() => setShowCreate((v) => !v)}
        onLoadDoneTasks={loadDoneTasks}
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
  const [isMounted, setIsMounted] = useState(false)

  useEffect(() => {
    setIsMounted(true)
  }, [])

  if (!isMounted) {
    return (
      <Card className="h-full flex flex-col overflow-hidden border-border">
        <div className="h-14 border-b border-border flex items-center justify-between px-4 bg-background shrink-0">
          <div className="flex items-center gap-6 h-full">
            <div className="flex items-center h-full gap-4">
              <button className="text-foreground font-bold border-b-2 border-blue-600 h-full px-1 text-sm uppercase">
                Kunlik
              </button>
              <button className="text-muted-foreground font-medium h-full px-1 text-sm uppercase">
                Haftalik
              </button>
            </div>
          </div>
        </div>
        <div className="flex-1 flex items-center justify-center bg-muted/30">
          <div className="animate-pulse text-muted-foreground">Yuklanmoqda...</div>
        </div>
      </Card>
    )
  }

  return (
    <React.Suspense fallback={<div>Yuklanmoqda...</div>}>
      <TaskErrorBoundary>
        <TasksPageInner />
      </TaskErrorBoundary>
    </React.Suspense>
  )
}
