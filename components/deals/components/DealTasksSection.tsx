'use client'

import { useEffect, useState, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, Plus, CheckCircle2, Circle, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'
import { api } from '@/lib/client/api'
import type { Task } from '@/lib/types/api'

interface DealTasksSectionProps {
  dealId: string
  onTaskUpdate?: () => void
}

export function DealTasksSection({ dealId, onTaskUpdate }: DealTasksSectionProps) {
  const router = useRouter()
  const [tasks, setTasks] = useState<Task[]>([])
  const [loading, setLoading] = useState(true)
  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const fetchTasks = useCallback(async () => {
    setLoading(true)
    try {
      const result = await api.tasks.list({ dealId, includeDone: true })
      const list = result?.tasks ?? []
      setTasks(Array.isArray(list) ? list : [])
    } catch {
      setTasks([])
    } finally {
      setLoading(false)
    }
  }, [dealId])

  useEffect(() => {
    fetchTasks()
  }, [fetchTasks])

  const handleCompleteToggle = useCallback(
    async (task: Task) => {
      setTogglingId(task.id)
      try {
        await api.tasks.complete(task.id, !task.isDone)
        await fetchTasks()
        onTaskUpdate?.()
      } catch {
        toast.error('Vazifa holatini yangilashda xatolik')
      } finally {
        setTogglingId(null)
      }
    },
    [fetchTasks, onTaskUpdate]
  )

  const handleDelete = useCallback(
    async (task: Task) => {
      setDeletingId(task.id)
      try {
        await api.tasks.delete(task.id)
        await fetchTasks()
        onTaskUpdate?.()
        toast.success('Vazifa o\'chirildi')
      } catch {
        toast.error('Vazifani o\'chirishda xatolik')
      } finally {
        setDeletingId(null)
      }
    },
    [fetchTasks, onTaskUpdate]
  )

  const formatDue = (dueAt: string | null) => {
    if (!dueAt) return '—'
    const d = new Date(dueAt)
    const now = new Date()
    now.setHours(0, 0, 0, 0)
    const isOverdue = d < now && !d.toDateString().startsWith(now.toDateString())
    return (
      <span className={cn('text-xs', isOverdue && 'text-destructive font-medium')}>
        {d.toLocaleDateString('uz-UZ')} {d.toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit' })}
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
          {tasks.length} ta vazifa
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="gap-2"
          onClick={() => router.push(`/tasks?dealId=${encodeURIComponent(dealId)}`)}
        >
          <Plus size={14} />
          Vazifa qo&apos;shish
        </Button>
      </div>

      {tasks.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-neutral-200/30 dark:bg-neutral-800/30 py-8 text-center text-sm text-neutral-500 dark:text-neutral-400">
          Bu bitim uchun vazifalar yo&apos;q. &quot;Vazifa qo&apos;shish&quot; orqali yangi vazifa yarating.
        </div>
      ) : (
        <ul className="space-y-2">
          {tasks.map((task) => (
            <li
              key={task.id}
              className={cn(
                'flex items-center gap-3 rounded-lg border border-border bg-neutral-50 dark:bg-neutral-900 p-3 transition-colors',
                task.isDone && 'opacity-70'
              )}
            >
              <button
                type="button"
                onClick={() => handleCompleteToggle(task)}
                disabled={togglingId === task.id}
                className="shrink-0 text-neutral-500 dark:text-neutral-400 hover:text-orange-500 disabled:opacity-50"
                aria-label={task.isDone ? 'Bekor qilish' : 'Bajarildi deb belgilash'}
              >
                {togglingId === task.id ? (
                  <Loader2 size={18} className="animate-spin" />
                ) : task.isDone ? (
                  <CheckCircle2 size={18} className="text-orange-500" />
                ) : (
                  <Circle size={18} />
                )}
              </button>
              <div className="min-w-0 flex-1">
                <p
                  className={cn(
                    'text-sm font-medium text-neutral-950 dark:text-neutral-50 truncate',
                    task.isDone && 'line-through text-neutral-500 dark:text-neutral-400'
                  )}
                >
                  {task.title || 'Vazifa'}
                </p>
                <div className="text-neutral-500 dark:text-neutral-400">{formatDue(task.dueAt)}</div>
              </div>
              <button
                type="button"
                onClick={() => handleDelete(task)}
                disabled={deletingId === task.id}
                className="shrink-0 p-1.5 text-neutral-500 dark:text-neutral-400 hover:text-destructive disabled:opacity-50 rounded"
                aria-label="O'chirish"
              >
                {deletingId === task.id ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <Trash2 size={16} />
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
