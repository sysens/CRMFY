'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Search, Plus, MoreHorizontal, CheckCircle2, Trash2 } from 'lucide-react'
import {
  DndContext,
  DragOverlay,
  closestCorners,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragStartEvent,
  type DragEndEvent,
  useDroppable,
  defaultDropAnimationSideEffects,
  type DropAnimation,
} from '@dnd-kit/core'
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { toast } from 'sonner'

import { useSearchParams } from 'next/navigation'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { Input } from '@/components/ui/input'
import { ContactPicker } from '@/components/ui/ContactPicker'
import { DealPicker } from '@/components/ui/DealPicker'
import { MemberPicker } from '@/components/ui/MemberPicker'
import { MultiMemberPicker } from '@/components/ui/MultiMemberPicker'

import type { Task, TaskBucket, TaskColumn } from './types'
import { TaskCard } from './TaskCard'

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

const baseColumns: Omit<TaskColumn, 'tasks'>[] = [
  { id: 'overdue', title: 'MUDDATI O\'TGAN VAZIFALAR', accentColor: 'border-red-500', headerTextColor: 'text-red-600' },
  { id: 'today', title: 'BUGUNGI VAZIFALAR', accentColor: 'border-green-500', headerTextColor: 'text-green-600' },
  { id: 'tomorrow', title: 'ERTAGI VAZIFALAR', accentColor: 'border-border', headerTextColor: 'text-muted-foreground' },
  { id: 'next_week', title: 'KELGUSI HAFTADAGI VAZIFALAR', accentColor: 'border-border', headerTextColor: 'text-muted-foreground' },
]

const SortableTaskItem = ({
  task,
  onCompleteToggle,
  onDelete,
  onUpdate,
  isSelected,
  onSelectToggle,
  isHighlighted,
}: {
  task: Task
  onCompleteToggle: (task: Task, nextDone: boolean) => void
  onDelete: (task: Task) => void
  onUpdate: (task: Task, payload: Partial<Pick<Task, 'type' | 'contact' | 'deal'>>) => Promise<void>
  isSelected: boolean
  onSelectToggle: (id: string) => void
  isHighlighted?: boolean
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
    data: { type: 'Task', task },
  })

  const style: React.CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
    opacity: isDragging ? 0.3 : 1,
    touchAction: 'none',
  }

  return (
    <div ref={setNodeRef} style={style} {...attributes} {...listeners}>
      <TaskCard 
        task={task} 
        onCompleteToggle={onCompleteToggle} 
        onDelete={onDelete} 
        onUpdate={onUpdate}
        isSelected={isSelected}
        onSelectToggle={onSelectToggle}
        isHighlighted={isHighlighted}
      />
    </div>
  )
}

const DroppableColumnBody = ({ column, children }: { column: TaskColumn; children: React.ReactNode }) => {
  const { setNodeRef } = useDroppable({ id: column.id })

  return (
    <div ref={setNodeRef} className="flex-1 overflow-y-auto px-2 custom-scrollbar pb-4 min-h-[100px] bg-[#060606]">
      {children}
    </div>
  )
}

function startOfToday() {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d
}

function bucketDueAt(target: TaskBucket, current?: string) {
  const base = startOfToday()
  const timeSource = current ? new Date(current) : new Date()
  const hours = Number.isNaN(timeSource.getHours()) ? 9 : timeSource.getHours()
  const minutes = Number.isNaN(timeSource.getMinutes()) ? 0 : timeSource.getMinutes()
  const result = new Date(base)
  result.setHours(hours, minutes, 0, 0)

    switch (target) {
      case 'overdue':
        result.setDate(result.getDate() - 1)
        break
      case 'today':
        break
      case 'tomorrow':
        result.setDate(result.getDate() + 1)
        break
      case 'next_week':
        result.setDate(result.getDate() + 7)
        break
      default:
        if (target.startsWith('day-')) {
          const dayIdx = parseInt(target.split('-')[1])
          if (!isNaN(dayIdx)) {
            result.setDate(result.getDate() + dayIdx)
          }
        }
    }


  return result
}

const TasksPageInner = () => {
  const searchParams = useSearchParams()
  const highlightId = searchParams.get('id')
  const tzOffsetMinutes = useMemo(() => new Date().getTimezoneOffset(), [])
  const [columns, setColumns] = useState<TaskColumn[]>(() => baseColumns.map((col) => ({ ...col, tasks: [] })))
  const [activeTask, setActiveTask] = useState<Task | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadingDone, setLoadingDone] = useState(false)
  const [saving, setSaving] = useState(false)
  const [showCreate, setShowCreate] = useState(false)
  const [showDone, setShowDone] = useState(false)
  const [doneTasks, setDoneTasks] = useState<Task[]>([])
  const [error, setError] = useState<string | null>(null)
  const [filterText, setFilterText] = useState('')
  const [debouncedFilter, setDebouncedFilter] = useState('')
  const [form, setForm] = useState({
    title: '',
    description: '',
    type: 'call' as Task['type'],
    dueDate: new Date().toISOString().slice(0, 10),
    dueTime: '09:00',
    contact: null as { id: string; name: string | null; phone?: string | null; email?: string | null } | null,
    deal: null as { id: string; title: string } | null,
    owner: null as { id: string; name: string | null } | null,
    assignees: [] as { id: string; name: string | null }[],
    reminderDate: '',
    reminderTime: '',
  })

  const [view, setView] = useState<'day' | 'week'>('day')
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([])
  const [isBulkLoading, setIsBulkLoading] = useState(false)

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const tasksById = useMemo(() => {
    const map = new Map<string, Task>()
    for (const col of columns) for (const t of col.tasks) map.set(t.id, t)
    return map
  }, [columns])

  const findColumnId = (id: string) => {
    return columns.find((col) => col.tasks.some((task) => task.id === id))?.id || columns.find((col) => col.id === id)?.id
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedFilter(filterText)
    }, 300)
    return () => clearTimeout(timer)
  }, [filterText])

  const loadColumns = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      if (view === 'day') {
        const res = await fetch(`/api/tasks?preset=all_buckets&tzOffsetMinutes=${tzOffsetMinutes}`)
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
        
        const res = await fetch(`/api/tasks?from=${start.toISOString()}&to=${end.toISOString()}&tzOffsetMinutes=${tzOffsetMinutes}`)
        if (!res.ok) throw new Error('Vazifalarni yuklashda xatolik')
        const data = await res.json() as { tasks?: Task[] }
        const allTasks = (data.tasks || []) as Task[]

        const weekCols: TaskColumn[] = []
        for (let i = 0; i < 7; i++) {
          const d = new Date(start)
          d.setDate(d.getDate() + i)
            const dateStr = d.toLocaleDateString('uz-UZ', { weekday: 'short', month: 'short', day: 'numeric' })
          const dayTasks = allTasks.filter(t => {
            const due = new Date(t.dueAt)
            return due.getDate() === d.getDate() && due.getMonth() === d.getMonth() && due.getFullYear() === d.getFullYear()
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
      setSelectedTaskIds([])
    } catch (err) {
      console.error(err)
      setError(err instanceof Error ? err.message : 'Vazifalarni yuklashda xatolik')
    } finally {
      setLoading(false)
    }
  }, [tzOffsetMinutes, view])

  useEffect(() => {
    loadColumns()
  }, [loadColumns])

  const toggleTaskSelection = (id: string) => {
    setSelectedTaskIds(prev => 
      prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
    )
  }

  const handleBulkComplete = async () => {
    if (selectedTaskIds.length === 0) return
    setIsBulkLoading(true)
    try {
      const res = await fetch('/api/tasks/bulk', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: selectedTaskIds, done: true }),
      })
      if (res.ok) {
        await loadColumns()
      }
    } catch (err) {
      console.error(err)
    } finally {
      setIsBulkLoading(false)
    }
  }

  const handleBulkDelete = async () => {
    if (selectedTaskIds.length === 0) return
    if (!window.confirm(`${selectedTaskIds.length} ta vazifani o'chirishni xohlaysizmi?`)) return
    setIsBulkLoading(true)
    try {
      const res = await fetch('/api/tasks/bulk', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: selectedTaskIds }),
      })
      if (res.ok) {
        await loadColumns()
      }
    } catch (err) {
      console.error(err)
    } finally {
      setIsBulkLoading(false)
    }
  }

  const loadDoneTasks = useCallback(async () => {
    setLoadingDone(true)
    try {
      const res = await fetch(`/api/tasks?done=true&limit=200&tzOffsetMinutes=${tzOffsetMinutes}`)
      if (!res.ok) {
        const body = await res.json().catch(() => null) as { error?: string } | null
        const msg = body?.error || (res.status === 401 ? 'Iltimos qaytadan kiring' : `Bajarilgan vazifalarni yuklashda xatolik (${res.status})`)
        setError((prev) => prev ?? msg)
        setDoneTasks([])
        return
      }
      const data = await res.json() as { tasks?: Task[] }
      setDoneTasks((data.tasks || []) as Task[])
    } catch (err) {
      console.error(err)
      setError((prev) => prev ?? (err instanceof Error ? err.message : 'Bajarilgan vazifalarni yuklashda xatolik'))
    } finally {
      setLoadingDone(false)
    }
  }, [tzOffsetMinutes])

  const handleDragStart = (event: DragStartEvent) => {
    const task = tasksById.get(String(event.active.id))
    if (task) setActiveTask(task)
  }

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event
    const activeId = String(active.id)
    const overId = over ? String(over.id) : null

    const activeColumnId = findColumnId(activeId)
    const overColumnId = overId ? findColumnId(overId) : null

    if (!activeColumnId || !overColumnId || !over) {
      setActiveTask(null)
      return
    }

    if (activeColumnId === overColumnId) {
      const columnIndex = columns.findIndex((c) => c.id === activeColumnId)
      const items = columns[columnIndex]?.tasks ?? []
      const activeIndex = items.findIndex((i) => i.id === activeId)
      const overIndex = items.findIndex((i) => i.id === overId)

      if (activeIndex !== overIndex && activeIndex >= 0 && overIndex >= 0) {
        setColumns((prev) => {
          const newCols = [...prev]
          newCols[columnIndex] = {
            ...newCols[columnIndex],
            tasks: arrayMove(items, activeIndex, overIndex),
          }
          return newCols
        })
      }
    } else {
      setColumns((prev) => {
        const sourceIndex = prev.findIndex((c) => c.id === activeColumnId)
        const targetIndex = prev.findIndex((c) => c.id === overColumnId)
        if (sourceIndex === -1 || targetIndex === -1) return prev
        const sourceTasks = prev[sourceIndex].tasks
        const moving = sourceTasks.find((t) => t.id === activeId)
        if (!moving) return prev
        const targetTasks = prev[targetIndex].tasks
        const overIndex = targetTasks.findIndex((t) => t.id === overId)
        const insertAt = overIndex >= 0 ? overIndex : targetTasks.length

        const newSource = sourceTasks.filter((t) => t.id !== activeId)
        const newTarget = [...targetTasks]
        newTarget.splice(insertAt, 0, moving)

        const newCols = [...prev]
        newCols[sourceIndex] = { ...prev[sourceIndex], tasks: newSource }
        newCols[targetIndex] = { ...prev[targetIndex], tasks: newTarget }
        return newCols
      })

      const task = tasksById.get(activeId)
      if (task) {
        try {
          const nextDueAt = bucketDueAt(overColumnId as TaskBucket, task.dueAt)
          await fetch(`/api/tasks/${task.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ dueAt: nextDueAt.toISOString() }),
          })
          await loadColumns()
        } catch (err) {
          console.error(err)
        }
      }
    }

    setActiveTask(null)
  }

  const dropAnimation: DropAnimation = {
    sideEffects: defaultDropAnimationSideEffects({
      styles: { active: { opacity: '0.3' } },
    }),
  }

  const handleCompleteToggle = useCallback(
    async (task: Task, nextDone: boolean) => {
      try {
        await fetch(`/api/tasks/${task.id}/complete`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ done: nextDone }),
        })
        await loadColumns()
        if (showDone) await loadDoneTasks()
      } catch (err) {
        console.error(err)
      }
    },
    [loadColumns, loadDoneTasks, showDone],
  )

  const handleDelete = useCallback(
    async (task: Task) => {
      try {
        await fetch(`/api/tasks/${task.id}`, { method: 'DELETE' })
        await loadColumns()
        if (showDone) await loadDoneTasks()
      } catch (err) {
        console.error(err)
      }
    },
    [loadColumns, loadDoneTasks, showDone],
  )

  const handleUpdate = useCallback(
    async (task: Task, payload: Partial<Pick<Task, 'type' | 'contact' | 'deal' | 'title' | 'description' | 'owner' | 'assignees' | 'reminderAt'>>) => {
      const body: {
        type?: Task['type']
        title?: string | null
        description?: string | null
        contactId?: string | null
        dealId?: string | null
        ownerId?: string | null
        assigneeIds?: string[]
        reminderAt?: string | null
      } = {}
      if (payload.type) body.type = payload.type
      if (payload.title !== undefined) body.title = payload.title
      if (payload.description !== undefined) body.description = payload.description
      if ('contact' in payload) body.contactId = payload.contact ? payload.contact.id : null
      if ('deal' in payload) body.dealId = payload.deal ? payload.deal.id : null
      if ('owner' in payload) body.ownerId = payload.owner ? payload.owner.id : null
      if ('assignees' in payload) body.assigneeIds = payload.assignees ? payload.assignees.map(a => a.id) : []
      if ('reminderAt' in payload) body.reminderAt = payload.reminderAt

      try {
        const res = await fetch(`/api/tasks/${task.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
        if (!res.ok) {
          const error = await res.json().catch(() => ({ error: '' }))
          const msg = (error as { error?: string })?.error || 'Vazifani yangilashda xatolik'
          toast.error(msg)
        }
        await loadColumns()
        if (showDone) await loadDoneTasks()
      } catch (err) {
        console.error(err)
      }
    },
    [loadColumns, loadDoneTasks, showDone],
  )

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    const dueAt = new Date(`${form.dueDate}T${form.dueTime || '09:00'}`)
    if (Number.isNaN(dueAt.getTime())) {
      toast.error('Noto\'g\'ri sana/vaqt')
      return
    }

    setSaving(true)
    try {
      let reminderAt: string | undefined
      if (form.reminderDate && form.reminderTime) {
        reminderAt = new Date(`${form.reminderDate}T${form.reminderTime}`).toISOString()
      }

      const res = await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: form.type,
          title: form.title || undefined,
          description: form.description || undefined,
          dueAt: dueAt.toISOString(),
          contactId: form.contact?.id,
          dealId: form.deal?.id,
          ownerId: form.owner?.id,
          assigneeIds: form.assignees.map(a => a.id),
          reminderAt,
        }),
      })

      if (!res.ok) {
          const error = await res.json().catch(() => ({ error: '' }))
          const msg = (error as { error?: string })?.error || 'Vazifa yaratishda xatolik'
          toast.error(msg)
          return
        }
      setShowCreate(false)
      setForm({
        title: '',
        description: '',
        type: 'call',
        dueDate: new Date().toISOString().slice(0, 10),
        dueTime: '09:00',
        contact: null,
        deal: null,
        owner: null,
        assignees: [],
        reminderDate: '',
        reminderTime: '',
      })

      await loadColumns()
    } catch (err) {
      console.error(err)
    } finally {
      setSaving(false)
    }
  }

  const filteredColumns = useMemo(() => {
    if (!debouncedFilter.trim()) return columns
    const lowerFilter = debouncedFilter.toLowerCase().trim()
    return columns.map((col) => ({
      ...col,
        tasks: col.tasks.filter((task) => {
          const title = task.title?.toLowerCase() || ''
          const description = task.description?.toLowerCase() || ''
          const contactName = task.contact?.name?.toLowerCase() || ''
          const dealTitle = task.deal?.title || ''
          const ownerName = task.owner?.name?.toLowerCase() || ''
          const taskType = task.type.toLowerCase()
          return (
            title.includes(lowerFilter) ||
            description.includes(lowerFilter) ||
            contactName.includes(lowerFilter) ||
            dealTitle.toLowerCase().includes(lowerFilter) ||
            ownerName.includes(lowerFilter) ||
            taskType.includes(lowerFilter)
          )
        }),

    }))
  }, [columns, debouncedFilter])

  const filteredDoneTasks = useMemo(() => {
    if (!debouncedFilter.trim()) return doneTasks
    const lowerFilter = debouncedFilter.toLowerCase().trim()
    return doneTasks.filter((task) => {
      const title = task.title?.toLowerCase() || ''
      const description = task.description?.toLowerCase() || ''
      const contactName = task.contact?.name?.toLowerCase() || ''
      const dealTitle = task.deal?.title || ''
      const ownerName = task.owner?.name?.toLowerCase() || ''
      const taskType = task.type.toLowerCase()
      return (
        title.includes(lowerFilter) ||
        description.includes(lowerFilter) ||
        contactName.includes(lowerFilter) ||
        dealTitle.toLowerCase().includes(lowerFilter) ||
        ownerName.includes(lowerFilter) ||
        taskType.includes(lowerFilter)
      )
    })
  }, [doneTasks, debouncedFilter])

  const totalTasks = filteredColumns.reduce((sum, c) => sum + c.tasks.length, 0)

  return (
    <Card className="h-full flex flex-col overflow-hidden border-border bg-background">
        <div className="h-14 border-b border-border flex items-center justify-between px-4 bg-card shrink-0">
          <div className="flex items-center gap-6 h-full">
            <div className="flex items-center h-full gap-4">
                <button 
                  onClick={() => setView('day')}
                  className={cn(
                    "h-full px-1 text-sm uppercase transition-all",
                    view === 'day' ? "text-foreground font-bold border-b-2 border-blue-600" : "text-muted-foreground font-medium hover:text-foreground"
                  )}
                >
                  Kunlik
                </button>
                <button 
                  onClick={() => setView('week')}
                  className={cn(
                    "h-full px-1 text-sm uppercase transition-all",
                    view === 'week' ? "text-foreground font-bold border-b-2 border-blue-600" : "text-muted-foreground font-medium hover:text-foreground"
                  )}
                >
                  Haftalik
                </button>
              </div>
      
              <Separator orientation="vertical" className="h-6" />
      
      
              <div className="relative group">
                <Search className="absolute left-0 top-1/2 -translate-y-1/2 text-muted-foreground group-hover:text-foreground transition-colors" size={18} />
                <input
                  type="text"
                  placeholder="Filtr"
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  className="pl-7 pr-4 py-1 text-sm bg-transparent border-none focus:outline-none focus:ring-0 placeholder-muted-foreground text-foreground w-64"
                />
              </div>
            </div>
      
            <div className="flex items-center gap-2">
              <div className="text-xs text-muted-foreground font-medium mr-2">
                {loading ? 'Yuklanmoqda...' : `${totalTasks} vazifa`}
              </div>
              <Button
                variant={showDone ? 'secondary' : 'ghost'}
                size="sm"
                className="text-xs"
                onClick={() => {
                  setShowDone((v) => {
                    const next = !v
                    if (!v) loadDoneTasks()
                    return next
                  })
                }}
              >
                {showDone ? 'Bajarilganlarni berkitish' : 'Bajarilganlarni ko\'rsatish'}
              </Button>
              <Button variant="ghost" size="icon" className="text-muted-foreground">
                <MoreHorizontal size={20} />
              </Button>
              <Button size="sm" className="font-bold uppercase tracking-wide gap-2 bg-blue-600 hover:bg-blue-700 text-white" onClick={() => setShowCreate((v) => !v)}>
                <Plus size={16} />
                VAZIFA QO'SHISH
              </Button>
            </div>
          </div>
    
            {error ? (
              <div className="px-4 py-2 bg-destructive/10 text-destructive text-xs border-b border-destructive/20">
                {error}
              </div>
            ) : null}
    
            {selectedTaskIds.length > 0 && (
              <div className="px-4 py-2 bg-blue-50 dark:bg-blue-900/20 border-b border-blue-100 dark:border-blue-900/30 flex items-center justify-between animate-in slide-in-from-top duration-200">
                <div className="flex items-center gap-4">
                  <span className="text-sm font-medium text-blue-700 dark:text-blue-400">
                    {selectedTaskIds.length} ta vazifa tanlandi
                  </span>
                  <div className="h-4 w-px bg-blue-200 dark:bg-blue-800" />
                  <div className="flex items-center gap-2">
                    <Button 
                      variant="ghost" 
                      size="sm" 
                      className="text-blue-700 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/40 hover:text-blue-800 dark:hover:text-blue-300 gap-2"
                      onClick={handleBulkComplete}
                      disabled={isBulkLoading}
                    >
                      <CheckCircle2 size={14} />
                      Bajarildi
                    </Button>
                    <Button 
                      variant="ghost" 
                      size="sm" 
                      className="text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/40 hover:text-red-700 dark:hover:text-red-300 gap-2"
                      onClick={handleBulkDelete}
                      disabled={isBulkLoading}
                    >
                      <Trash2 size={14} />
                      O'chirish
                    </Button>
                  </div>
                </div>
                <Button 
                  variant="ghost" 
                  size="sm" 
                  onClick={() => setSelectedTaskIds([])}
                  className="text-blue-700 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/40"
                >
                  Tanlovni bekor qilish
                </Button>
              </div>
            )}
    
    
            {showCreate ? (
              <form onSubmit={handleCreate} className="border-b border-border px-4 py-3 bg-muted/50">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
                  <div className="flex flex-col gap-1">
                    <span className="text-xs text-muted-foreground font-medium">Vazifa nomi</span>
                    <Input
                      placeholder="Nima qilinishi kerak?"
                      value={form.title}
                      onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
                      required
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="text-xs text-muted-foreground font-medium">Tavsif (ixtiyoriy)</span>
                    <Input
                      placeholder="Batafsil ma'lumot..."
                      value={form.description}
                      onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
                    />
                  </div>
                </div>
                
                <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
                  <div className="flex flex-col gap-1">
                    <span className="text-xs text-muted-foreground font-medium">Muddati</span>
                    <Input
                      type="date"
                      value={form.dueDate}
                      onChange={(e) => setForm((prev) => ({ ...prev, dueDate: e.target.value }))}
                      required
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="text-xs text-muted-foreground font-medium">Vaqti</span>
                    <Input
                      type="time"
                      value={form.dueTime}
                      onChange={(e) => setForm((prev) => ({ ...prev, dueTime: e.target.value }))}
                    />
                  </div>
                    <div className="flex flex-col gap-1">
                      <span className="text-xs text-muted-foreground font-medium">Turi</span>
                      <Select 
                        value={form.type} 
                        onValueChange={(v) => setForm((prev) => ({ ...prev, type: v as Task['type'] }))}
                      >
                        <SelectTrigger className="bg-background border-border">
                          <SelectValue placeholder="Tanlang" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="call">Qo'ng'iroq</SelectItem>
                          <SelectItem value="meet">Uchrashuv</SelectItem>
                          <SelectItem value="email">Email</SelectItem>
                          <SelectItem value="message">Xabar</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  <div className="flex flex-col gap-1">
                    <span className="text-xs text-muted-foreground font-medium">Kontakt (ixtiyoriy)</span>
                    <ContactPicker value={form.contact} onChange={(c) => setForm((prev) => ({ ...prev, contact: c }))} />
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="text-xs text-muted-foreground font-medium">Bitim (ixtiyoriy)</span>
                    <DealPicker value={form.deal} onChange={(d) => setForm((prev) => ({ ...prev, deal: d }))} />
                  </div>
                    <div className="flex flex-col gap-1">
                      <span className="text-xs text-muted-foreground font-medium">Mas'ul (ixtiyoriy)</span>
                      <MemberPicker value={form.owner} onChange={(o) => setForm((prev) => ({ ...prev, owner: o }))} />
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="text-xs text-muted-foreground font-medium">Ijrochilar (ixtiyoriy)</span>
                      <MultiMemberPicker value={form.assignees} onChange={(a) => setForm((prev) => ({ ...prev, assignees: a }))} />
                    </div>
                  </div>
  
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mt-3">
                    <div className="flex flex-col gap-1">
                      <span className="text-xs text-muted-foreground font-medium">Eslatma sanasi</span>
                      <Input
                        type="date"
                        value={form.reminderDate}
                        onChange={(e) => setForm((prev) => ({ ...prev, reminderDate: e.target.value }))}
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="text-xs text-muted-foreground font-medium">Eslatma vaqti</span>
                      <Input
                        type="time"
                        value={form.reminderTime}
                        onChange={(e) => setForm((prev) => ({ ...prev, reminderTime: e.target.value }))}
                      />
                    </div>
                  </div>
        
                  <div className="flex items-center justify-end gap-2 mt-3">
                  <Button type="button" variant="ghost" size="sm" onClick={() => setShowCreate(false)}>
                    Bekor qilish
                  </Button>
                  <Button size="sm" type="submit" disabled={saving} className="bg-blue-600 hover:bg-blue-700 text-white">
                    {saving ? 'Saqlanmoqda...' : 'Vazifani saqlash'}
                  </Button>
                </div>
              </form>
            ) : null}
    
          <DndContext
            sensors={sensors}
            collisionDetection={closestCorners}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
          >
            <div className="flex-1 overflow-x-auto bg-muted/30">
              <div className="flex h-full min-w-max p-4 gap-4">
                {filteredColumns.map((col) => {
                  const count = col.tasks.length
                  return (
                      <div
                        key={col.id}
                        className="w-[300px] xl:w-[350px] flex flex-col h-full border-r border-border last:border-r-0"
                      >
                        <div className={`bg-foreground text-background dark:bg-background dark:text-foreground p-3 border-t-[3px] text-center ${col.accentColor}`}>
                          <h3 className="text-[11px] font-bold uppercase tracking-wider mb-1">{col.title}</h3>
                          <div className="text-[11px] text-muted-foreground font-medium">{count} ta vazifa</div>
                        </div>
    
                        <DroppableColumnBody column={col}>
                          <div className="p-3">
                            <SortableContext items={col.tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
                              {col.tasks.map((task) => (
                                <SortableTaskItem
                                  key={task.id}
                                  task={task}
                                  onCompleteToggle={handleCompleteToggle}
                                  onDelete={handleDelete}
                                  onUpdate={handleUpdate}
                                    isSelected={selectedTaskIds.includes(task.id)}
                                    onSelectToggle={toggleTaskSelection}
                                    isHighlighted={task.id === highlightId}
                                  />
                              ))}
                            </SortableContext>
                          </div>
                        </DroppableColumnBody>
    
                    </div>
                  )
                })}
              </div>
            </div>
            <DragOverlay dropAnimation={dropAnimation}>{activeTask ? <TaskCard task={activeTask} /> : null}</DragOverlay>
          </DndContext>
    
              {showDone ? (
                <div className="border-t border-border bg-background px-4 py-3 overflow-hidden flex flex-col">
                  <div className="flex items-center justify-between mb-4">
                    <div className="text-xs font-black text-muted-foreground uppercase tracking-widest">Bajarilgan vazifalar</div>
                    <div className="text-[10px] font-bold bg-muted px-2 py-0.5 rounded-full text-muted-foreground">
                      {loadingDone ? 'Yuklanmoqda...' : `${filteredDoneTasks.length} ta`}
                    </div>
                  </div>
                  
                  <div className="flex-1 overflow-auto max-h-[400px] border rounded-xl">
                    <Table>
                      <TableHeader className="bg-muted/50">
                        <TableRow>
                          <TableHead className="w-[100px] text-[10px] font-bold uppercase">Turi</TableHead>
                          <TableHead className="text-[10px] font-bold uppercase">Vazifa</TableHead>
                          <TableHead className="text-[10px] font-bold uppercase">Mijoz / Bitim</TableHead>
                          <TableHead className="text-[10px] font-bold uppercase text-right">Amallar</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredDoneTasks.map((task) => (
                          <TableRow key={task.id} className="group">
                            <TableCell>
                              <span className="text-[10px] font-bold uppercase px-2 py-1 rounded bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400">
                                {task.type === 'call' ? 'Qo\'ng\'iroq' : task.type === 'meet' ? 'Uchrashuv' : task.type === 'email' ? 'Email' : 'Xabar'}
                              </span>
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-col">
                                <span className="font-bold text-sm line-through opacity-50">{task.title}</span>
                                {task.description && <span className="text-xs text-muted-foreground line-clamp-1">{task.description}</span>}
                              </div>
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-col gap-1">
                                {task.contact && (
                                  <span className="text-xs font-medium flex items-center gap-1">
                                    <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                                    {task.contact.name}
                                  </span>
                                )}
                                {task.deal && (
                                  <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                                    <span className="w-1.5 h-1.5 rounded-full bg-orange-500" />
                                    {task.deal.title}
                                  </span>
                                )}
                              </div>
                            </TableCell>
                            <TableCell className="text-right">
                              <Button 
                                variant="ghost" 
                                size="sm" 
                                onClick={() => handleCompleteToggle(task, false)}
                                className="h-8 text-xs font-bold text-blue-600 hover:text-blue-700 hover:bg-blue-50"
                              >
                                Qaytarish
                              </Button>
                              <Button 
                                variant="ghost" 
                                size="icon" 
                                onClick={() => handleDelete(task)}
                                className="h-8 w-8 text-muted-foreground hover:text-red-600"
                              >
                                <Trash2 size={14} />
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                        {filteredDoneTasks.length === 0 && !loadingDone && (
                          <TableRow>
                            <TableCell colSpan={4} className="h-24 text-center text-muted-foreground text-sm italic">
                              Bajarilgan vazifalar yo'q
                            </TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              ) : null}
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
                    <button className="text-foreground font-bold border-b-2 border-blue-600 h-full px-1 text-sm uppercase">Kunlik</button>
                    <button className="text-muted-foreground font-medium h-full px-1 text-sm uppercase">Haftalik</button>
                    <button className="text-muted-foreground font-medium h-full px-1 text-sm uppercase">Oylik</button>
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
            <TasksPageInner />
          </React.Suspense>
        )
      }