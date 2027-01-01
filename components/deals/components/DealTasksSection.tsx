'use client'

import { useEffect, useState, useCallback } from 'react'
import { Loader2, Plus, CheckCircle2, Circle, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'
import { api, ApiError } from '@/lib/client/api'
import { formatUzDate } from '@/lib/shared/uz-date'
import { ConfirmDialog } from '@/components/tasks/components/ConfirmDialog'
import { TaskCreateForm } from '@/components/tasks/components/TaskCreateForm'
import { useTaskForm } from '@/components/tasks/hooks/useTaskForm'
import { useTaskPermissions } from '@/components/tasks/hooks/useTaskPermissions'
import type { Task } from '@/lib/types/api'

interface DealTasksSectionProps {
  dealId: string
  dealTitle: string
  onTaskUpdate?: () => void
}

export function DealTasksSection({ dealId, dealTitle, onTaskUpdate }: DealTasksSectionProps) {
  const { form, setForm, saving, handleCreate, resetForm } = useTaskForm()
  const { canCreate, canDelete, canEdit } = useTaskPermissions()
  const [showCreate, setShowCreate] = useState(false)
  const [tasks, setTasks] = useState<Task[]>([])
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [taskToDelete, setTaskToDelete] = useState<Task | null>(null)

  const [prevDealId, setPrevDealId] = useState(dealId)

  if (dealId !== prevDealId) {
    setPrevDealId(dealId)
    setLoading(true)
  }

  const fetchTasks = useCallback(
    () =>
      api.tasks
        .list({ dealId, includeDone: true })
        .then((result) => {
          const list = result?.tasks ?? []
          setTasks(Array.isArray(list) ? list : [])
          setLoadFailed(false)
        })
        .catch(() => setLoadFailed(true))
        .finally(() => setLoading(false)),
    [dealId]
  )

  useEffect(() => {
    void fetchTasks()
  }, [fetchTasks])

  const refreshTasks = useCallback(() => {
    setLoading(true)
    return fetchTasks()
  }, [fetchTasks])

  const handleCompleteToggle = useCallback(
    async (task: Task) => {
      setTogglingId(task.id)
      try {
        await api.tasks.complete(task.id, !task.isDone)
        await refreshTasks()
        onTaskUpdate?.()
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Vazifa holatini yangilashda xatolik')
      } finally {
        setTogglingId(null)
      }
    },
    [refreshTasks, onTaskUpdate]
  )

  const handleDelete = useCallback(
    async (task: Task) => {
      setDeletingId(task.id)
      try {
        await api.tasks.delete(task.id)
        await refreshTasks()
        onTaskUpdate?.()
        toast.success('Vazifa o\'chirildi')
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Vazifani o\'chirishda xatolik')
      } finally {
        setDeletingId(null)
      }
    },
    [refreshTasks, onTaskUpdate]
  )

  const formatDue = ({ dueAt, isDone }: Task) => {
    if (!dueAt) return '—'
    const isOverdue = !isDone && new Date(dueAt) < new Date()
    return (
      <span className={cn('text-xs', isOverdue && 'text-destructive font-medium')}>
        {formatUzDate(dueAt, { year: true, time: true })}
      </span>
    )
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="w-8 h-8 animate-spin text-neutral-500 dark:text-neutral-400" />
      </div>
    )
  }

  return (
    <div className="space-y-4 animate-in fade-in slide-in-from-bottom-4 duration-300">
      <div className="flex items-center justify-between">
        <span className="text-sm text-neutral-500 dark:text-neutral-400">
          {loadFailed ? null : `${tasks.length} ta vazifa`}
        </span>
        {canCreate && !showCreate ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-2"
            onClick={() => {
              setForm((prev) => ({ ...prev, deal: { id: dealId, title: dealTitle } }))
              setShowCreate(true)
            }}
          >
            <Plus size={14} />
            Vazifa qo&apos;shish
          </Button>
        ) : null}
      </div>

      {showCreate ? (
        // Bitim oynasi har doim qorong'i, forma esa mavzuga bog'liq — shuning uchun `dark`
        <div
          className="rounded-md border border-border"
          data-task-form
          onKeyDown={(event) => {
            // Escape faqat formani yopadi (oynani DealDetailModal ushlab turadi)
            if (event.key !== 'Escape' || !event.currentTarget.contains(event.target as Node)) return
            setShowCreate(false)
            resetForm()
          }}
        >
          <TaskCreateForm
            form={form}
            setForm={setForm}
            saving={saving}
            onSubmit={(event) =>
              void handleCreate(event, () => {
                setShowCreate(false)
                void refreshTasks()
                onTaskUpdate?.()
              })
            }
            onCancel={() => {
              setShowCreate(false)
              resetForm()
            }}
          />
        </div>
      ) : null}

      {loadFailed ? (
        <div
          role="alert"
          className="flex flex-col items-center gap-3 rounded-md border border-dashed border-border bg-neutral-50 dark:bg-neutral-950 py-8 text-center text-sm text-neutral-500 dark:text-neutral-400"
        >
          Vazifalarni yuklab bo&apos;lmadi.
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void refreshTasks()}
          >
            Qayta urinish
          </Button>
        </div>
      ) : tasks.length === 0 ? (
        <div className="rounded-md border border-dashed border-border bg-neutral-50 dark:bg-neutral-950 py-8 text-center text-sm text-neutral-500 dark:text-neutral-400">
          Bu bitim uchun vazifalar yo&apos;q.
          {canCreate ? <> &quot;Vazifa qo&apos;shish&quot; orqali yangi vazifa yarating.</> : null}
        </div>
      ) : (
        <ul className="space-y-2">
          {tasks.map((task) => (
            <li
              key={task.id}
              className={cn(
                'flex items-center gap-3 rounded-md border border-border bg-neutral-50 dark:bg-neutral-950 p-3 transition-colors',
                task.isDone && 'opacity-70'
              )}
            >
              {canEdit(task) ? (
                <button
                  type="button"
                  onClick={() => handleCompleteToggle(task)}
                  disabled={togglingId === task.id}
                  className="shrink-0 text-neutral-500 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-neutral-50 disabled:opacity-50"
                  aria-label={task.isDone ? 'Bajarilmagan deb belgilash' : 'Bajarildi deb belgilash'}
                >
                  {togglingId === task.id ? (
                    <Loader2 size={18} className="animate-spin" />
                  ) : task.isDone ? (
                    <CheckCircle2 size={18} className="text-neutral-950 dark:text-neutral-50" />
                  ) : (
                    <Circle size={18} />
                  )}
                </button>
              ) : (
                <span role="img" aria-label={task.isDone ? 'Bajarilgan' : 'Bajarilmagan'} className="shrink-0 text-neutral-500 dark:text-neutral-400">
                  {task.isDone ? <CheckCircle2 size={18} className="text-neutral-950 dark:text-neutral-50" /> : <Circle size={18} />}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p
                  className={cn(
                    'text-sm font-medium text-neutral-950 dark:text-neutral-50 truncate',
                    task.isDone && 'line-through text-neutral-500 dark:text-neutral-400'
                  )}
                >
                  {task.title || 'Vazifa'}
                </p>
                <div className="text-neutral-500 dark:text-neutral-400">{formatDue(task)}</div>
              </div>
              {canDelete(task) ? (
                <button
                  type="button"
                  onClick={() => setTaskToDelete(task)}
                  disabled={deletingId === task.id}
                  className="shrink-0 p-1.5 text-neutral-500 dark:text-neutral-400 hover:text-red-400 disabled:opacity-50 rounded"
                  aria-label="O'chirish"
                >
                  {deletingId === task.id ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <Trash2 size={16} />
                  )}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {taskToDelete ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setTaskToDelete(null)}
          title="Vazifani o'chirish"
          description={`"${taskToDelete.title || 'Vazifa'}" vazifasini o'chirishni xohlaysizmi?`}
          confirmText="O'chirish"
          onConfirm={() => void handleDelete(taskToDelete)}
          variant="destructive"
        />
      ) : null}
    </div>
  )
}
