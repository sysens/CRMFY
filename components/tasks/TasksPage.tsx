/**
 * Tasks Page - Refactored Version
 * 
 * Modular struktura bilan qayta yozilgan vazifalar sahifasi
 * Clean Architecture tamoyillariga rioya qilgan holda
 */

'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import useSWR, { useSWRConfig } from 'swr'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { useRealtime } from '@/components/realtime-provider'
import { api } from '@/lib/client/api'
import { cn } from '@/lib/utils'

// Hooks
import { useTaskColumns } from './hooks/useTaskColumns'
import { useTaskForm } from './hooks/useTaskForm'
import { useTaskFilters } from './hooks/useTaskFilters'
import { useTaskActions } from './hooks/useTaskActions'
import { useDoneTasks } from './hooks/useDoneTasks'
import { useBulkActions } from './hooks/useBulkActions'
import { useTaskCustomStages } from './hooks/useTaskCustomStages'
import { useTaskPermissions } from './hooks/useTaskPermissions'
import { BOARD_REFRESH_MS, COLUMN_PAGE_SIZE, KEYBOARD_SHORTCUTS } from './constants'
import type { Task, TaskView } from './types'

// Components
import { TaskCard } from './TaskCard'
import { TaskHeader } from './components/TaskHeader'
import { BulkActionsBar } from './components/BulkActionsBar'
import { TaskCreateForm } from './components/TaskCreateForm'
import { TaskColumns } from './components/TaskColumns'
import { TaskDoneList } from './components/TaskDoneList'
import { TaskErrorBoundary } from './components/TaskErrorBoundary'
import { TaskColumnsSkeletonLoader } from './components/TaskColumnSkeleton'
import { ConfirmDialog } from './components/ConfirmDialog'

const TasksPageInner = () => {
  const router = useRouter()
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
    firstLoading,
    error,
    truncated,
    loadColumns,
    loadMoreTasks,
    loadingMoreColumnId,
    tasksById,
    findColumnId,
  } = useTaskColumns({ view, tzOffsetMinutes, customStages })

  // Boshqa xodimlarning o'zgarishlari: oynaga qaytilganda, har daqiqada va yangi vazifa bildirishnomasida
  const { mutate: refreshBoard } = useSWR<void>(
    'tasks-board-refresh',
    async () => {
      // Kartasi ko'chib ketsa yozilgan matn, birinchi sahifa qayta olinsa "Ko'proq yuklash" bilan ochilganlari yo'qolardi
      const busy =
        document.querySelector('[data-task-editing]') !== null ||
        loadingMoreColumnId !== null ||
        (view === 'day' && columns.some((column) => column.tasks.length > COLUMN_PAGE_SIZE))
      if (!busy) await loadColumns(true)
    },
    { refreshInterval: BOARD_REFRESH_MS, revalidateOnFocus: true, revalidateOnMount: false }
  )
  const { notifications } = useRealtime()
  const newestTaskNotice = notifications.find((item) => item.type?.startsWith('task_'))?.key
  const seenTaskNoticeRef = useRef(newestTaskNotice)
  useEffect(() => {
    if (seenTaskNoticeRef.current === newestTaskNotice) return
    seenTaskNoticeRef.current = newestTaskNotice
    void refreshBoard()
  }, [newestTaskNotice, refreshBoard])

  const { doneTasks, loadingDone, doneError, hasMoreDone, loadDoneTasks, loadMoreDoneTasks } = useDoneTasks(tzOffsetMinutes)

  const { form, setForm, isDirty, saving, handleCreate, resetForm } = useTaskForm()

  const { currentUserId, canCreate, canDelete, canEdit } = useTaskPermissions()
  const [taskToDelete, setTaskToDelete] = useState<Task | null>(null)

  // Havoladagi vazifa taxtada bo'lmasa (bajarilgan, uzoq muddatli yoki hali yuklanmagan) alohida olinadi
  const linkedTaskId = highlightId && !firstLoading && !tasksById.has(highlightId) ? highlightId : null
  // Manzildan olib tashlanadi: aks holda o'sha bildirishnoma yana bosilganda manzil o'zgarmay, vazifa ochilmasdi
  const closeLinkedTask = () => router.replace('/tasks', { scroll: false })
  const {
    data: linked,
    error: linkedError,
    mutate: reloadLinkedTask,
  } = useSWR<{ task: Task }, Error>(
    linkedTaskId ? `/api/tasks/${encodeURIComponent(linkedTaskId)}` : null,
    (url: string) => api.request<{ task: Task }>(url),
    { revalidateOnFocus: false, shouldRetryOnError: false }
  )
  const { mutate: globalMutate } = useSWRConfig()
  const reloadAfterAction = useCallback(async () => {
    // Bajarilgan yoki o'chirilgan vazifaning eslatmasi serverda o'qilgan bo'ldi: qo'ng'iroqcha ham yangilansin
    void globalMutate((key) => Array.isArray(key) && key[0] === '/api/notifications')
    await Promise.all([loadColumns(), reloadLinkedTask()])
  }, [globalMutate, loadColumns, reloadLinkedTask])

  const {
    filterText,
    setFilterText,
    ownershipFilter,
    setOwnershipFilter,
    filteredColumns,
    filteredDoneTasks,
  } = useTaskFilters(columns, doneTasks, currentUserId)
  const { handleCompleteToggle, handleDelete, handleUpdate } = useTaskActions({
    loadColumns: reloadAfterAction,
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
    loadColumns: reloadAfterAction,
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
      if (canCreate && (e.ctrlKey || e.metaKey) && e.key === KEYBOARD_SHORTCUTS.NEW_TASK) {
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
      
      // Escape: Formalarni yopish (ochiq menyu yoki dialog Escape'ni o'zi ishlatgan bo'lsa — tegilmaydi)
      if (e.key === KEYBOARD_SHORTCUTS.CANCEL && !e.defaultPrevented) {
        // To'ldirilgan forma faqat "Bekor qilish" bilan yopiladi
        if (showCreate && !isDirty) {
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
  }, [canCreate, showCreate, isDirty, selectedTaskIds.length, resetForm, setSelectedTaskIds, loadDoneTasks])

  // Filtr yoqilganda faqat topilganlar, aks holda hali yuklanmaganlar ham sanaladi
  const totalTasks = filteredColumns.reduce(
    (sum, c) => sum + c.tasks.length + (filteredColumns === columns ? c.unloadedCount ?? 0 : 0),
    0
  )

  // Hech narsa yuklanmagan: bo'sh ustunlar va "0 vazifa" vazifa yo'qdek ko'rinardi
  const boardFailed = error !== null && tasksById.size === 0

  // Handlers
  const handleViewChange = (nextView: TaskView) => {
    setSelectedTaskIds([])
    setView(nextView)
  }

  const handleCreateSubmit = async (e: React.FormEvent) => {
    await handleCreate(e, async () => {
      setShowCreate(false)
      await loadColumns()
    })
  }

  const confirmDelete = async (task: Task) => {
    if ((await handleDelete(task)) && task.id === highlightId) closeLinkedTask()
  }

  // Umumiy amal bitta ruxsatsiz vazifa uchun ham butunlay rad etiladi
  const canSelected = (allowed: (task: Task) => boolean) =>
    selectedTaskIds.every((id) => {
      const task = tasksById.get(id)
      return task !== undefined && allowed(task)
    })

  return (
    <Card
      className={cn(
        'h-full flex flex-col overflow-hidden rounded-2xl border border-border/70 bg-neutral-50/60 dark:bg-neutral-900/60 pt-0 shadow-sm backdrop-blur-xl',
        // Past ekranda taxta va bajarilganlar ro'yxati sig'masa, sahifa aylanadi
        showCreate ? 'overflow-visible' : 'overflow-y-auto'
      )}
    >
      <TaskHeader
        view={view}
        setView={handleViewChange}
        filterText={filterText}
        setFilterText={setFilterText}
        totalTasks={totalTasks}
        loading={loading || boardFailed}
        showDone={showDone}
        setShowDone={setShowDone}
        onShowCreate={canCreate ? () => setShowCreate((v) => !v) : undefined}
        onLoadDoneTasks={loadDoneTasks}
        customStages={customStages}
        onAddCustomStage={addCustomStage}
        onRemoveCustomStage={removeCustomStage}
        ownershipFilter={ownershipFilter}
        onOwnershipFilterChange={setOwnershipFilter}
      />

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 px-4 py-2 bg-destructive/10 text-destructive text-xs border-b border-destructive/20"
        >
          {error}
          <Button variant="outline" size="sm" className="h-8 rounded-lg text-xs" disabled={loading} onClick={() => void loadColumns()}>
            Qayta urinish
          </Button>
        </div>
      )}

      {truncated && !loading && (
        <div role="status" className="px-4 py-2 text-xs text-neutral-500 dark:text-neutral-400 border-b border-border/70">
          Bu oraliqda vazifalar juda ko&apos;p: faqat muddati eng erta bo&apos;lganlari ko&apos;rsatildi.
        </div>
      )}

      <BulkActionsBar
        selectedCount={selectedTaskIds.length}
        isBulkLoading={isBulkLoading}
        onBulkComplete={canSelected(canEdit) ? handleBulkComplete : undefined}
        onBulkDelete={canSelected(canDelete) ? handleBulkDelete : undefined}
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

      {linkedTaskId && (linked || linkedError) ? (
        <section aria-label="Havoladagi vazifa" className="shrink-0 border-b border-border/70 px-4 py-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-sm font-medium">Havoladagi vazifa</h3>
            <Button variant="ghost" size="sm" onClick={closeLinkedTask}>
              Yopish
            </Button>
          </div>
          {linked ? (
            <div className="max-h-[50vh] max-w-sm overflow-y-auto">
              <TaskCard
                task={linked.task}
                isHighlighted
                onCompleteToggle={canEdit(linked.task) ? handleCompleteToggle : undefined}
                onDelete={canDelete(linked.task) ? setTaskToDelete : undefined}
                onUpdate={canEdit(linked.task) ? handleUpdate : undefined}
              />
            </div>
          ) : (
            <p role="alert" className="text-sm text-destructive">
              {linkedError?.message}
            </p>
          )}
        </section>
      ) : null}

      {firstLoading ? (
        <TaskColumnsSkeletonLoader view={view} />
      ) : boardFailed ? null : (
        <TaskColumns
          columns={filteredColumns}
          allColumns={columns}
          // Yuklash xatosida ekranda oldingi ko'rinish ustunlari qolishi mumkin — ular kunlik tartib ustiga yozilmasin
          layoutEditable={view === 'day' && !error}
          onRenameCustomStage={addCustomStage}
          loadingMoreColumnId={loadingMoreColumnId}
          onLoadMore={(columnId) => void loadMoreTasks(columnId)}
          setColumns={setColumns}
          tasksById={tasksById}
          findColumnId={findColumnId}
          onCompleteToggle={handleCompleteToggle}
          onDelete={setTaskToDelete}
          canDelete={canDelete}
          canEdit={canEdit}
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
          filtered={filteredDoneTasks !== doneTasks}
          loading={loadingDone}
          error={doneError}
          onRetry={() => void loadDoneTasks()}
          hasMore={hasMoreDone}
          onLoadMore={() => void loadMoreDoneTasks()}
          onCompleteToggle={handleCompleteToggle}
          onDelete={setTaskToDelete}
          canDelete={canDelete}
          canEdit={canEdit}
        />
      )}

      {taskToDelete ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setTaskToDelete(null)}
          title="Vazifani o'chirish"
          description={`"${taskToDelete.title || 'Vazifa'}" vazifasini o'chirishni xohlaysizmi?`}
          confirmText="O'chirish"
          onConfirm={() => void confirmDelete(taskToDelete)}
          variant="destructive"
        />
      ) : null}

      <ConfirmDialog
        open={showDeleteConfirm}
        onOpenChange={setShowDeleteConfirm}
        title="Vazifalarni o'chirish"
        description={`${selectedTaskIds.length} ta vazifani o'chirishni xohlaysizmi? Ular savatchaga o'tkaziladi.`}
        confirmText="O'chirish"
        cancelText="Bekor qilish"
        onConfirm={() => {
          if (highlightId && selectedTaskIds.includes(highlightId)) closeLinkedTask()
          void confirmBulkDelete()
        }}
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
