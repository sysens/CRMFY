'use client'

import { useState } from 'react'
import { CheckCircle2, Circle, ListTodo, Loader2, MessageSquare, Plus } from 'lucide-react'

import { MIN_TASK_DATE } from '@/components/tasks/utils/validation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { MemberPicker } from '@/components/ui/MemberPicker'
import { Textarea } from '@/components/ui/textarea'
import { formatMentions } from '@/lib/shared/mentions'
import { formatUzDate } from '@/lib/shared/uz-date'
import { cn } from '@/lib/utils'

interface MemberReference {
  id: string
  name: string | null
}

interface LeadDetailSidePanelNote {
  id: string
  body: string
  createdAt: string
  author?: { name: string | null }
  status?: 'pending' | 'failed'
}

interface LeadDetailSidePanelTask {
  id: string
  title?: string | null
  description?: string | null
  dueAt: string
  isDone: boolean
  ownerId?: string | null
  owner?: MemberReference | null
  assignees?: Array<{ id: string }>
  status?: 'pending' | 'failed'
}

interface LeadDetailSidePanelsProps {
  canAddNote: boolean
  canAddTask: boolean
  /** Boshqa xodimga vazifa berish huquqi (tasks:edit_all). Bo'lmasa server vazifani faqat o'ziga biriktiradi */
  canAssignTask: boolean
  canCompleteTask: (task: LeadDetailSidePanelTask) => boolean
  mentionMember: MemberReference | null
  newNote: string
  newTask: string
  notes: LeadDetailSidePanelNote[]
  /** datetime-local maydoni qiymati (mahalliy vaqt) */
  taskDueAt: string
  taskOwner: MemberReference | null
  tasks: LeadDetailSidePanelTask[]
  onAddNote: () => Promise<void>
  onAddTask: () => Promise<void>
  onMentionMemberChange: (member: MemberReference | null) => void
  onNewNoteChange: (value: string) => void
  onNewTaskChange: (value: string) => void
  onTaskDueAtChange: (value: string) => void
  onTaskOwnerChange: (member: MemberReference | null) => void
  onToggleTask: (task: LeadDetailSidePanelTask) => Promise<void>
}

export function LeadDetailSidePanels({
  canAddNote,
  canAddTask,
  canAssignTask,
  canCompleteTask,
  mentionMember,
  newNote,
  newTask,
  notes,
  taskDueAt,
  taskOwner,
  tasks,
  onAddNote,
  onAddTask,
  onMentionMemberChange,
  onNewNoteChange,
  onNewTaskChange,
  onTaskDueAtChange,
  onTaskOwnerChange,
  onToggleTask,
}: LeadDetailSidePanelsProps) {
  const [togglingTaskId, setTogglingTaskId] = useState<string | null>(null)

  const toggleTask = async (task: LeadDetailSidePanelTask) => {
    setTogglingTaskId(task.id)
    await onToggleTask(task)
    setTogglingTaskId(null)
  }

  return (
    <div className="grid h-full min-h-0 grid-cols-1 gap-4 xl:grid-cols-2">
      <section className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900 text-neutral-100 shadow-2xl">
        <div className="flex shrink-0 items-center gap-2 border-b border-neutral-800 px-4 py-3">
          <MessageSquare className="h-4 w-4 text-neutral-500" aria-hidden="true" />
          <h3 className="text-xs font-bold uppercase tracking-wide text-neutral-200">Eslatmalar</h3>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
          {notes.length > 0 ? (
            notes.map((note) => (
              <div key={note.id} className="relative rounded-md border border-neutral-800 bg-neutral-950 p-3 text-sm">
                {note.status === 'pending' ? (
                  <Loader2 className="absolute right-2 top-2 h-3.5 w-3.5 animate-spin text-neutral-500" aria-hidden="true" />
                ) : null}
                <p className="whitespace-pre-wrap break-words text-neutral-100">{formatMentions(note.body)}</p>
                <div className="mt-2 flex items-center justify-between gap-3 text-[10px] italic text-neutral-500">
                  <span className="truncate">{note.author?.name || 'Tizim'}</span>
                  <span className="shrink-0">
                    {note.status === 'failed' ? 'Yuborilmadi' : formatUzDate(note.createdAt, { time: true, year: true })}
                  </span>
                </div>
              </div>
            ))
          ) : (
            <div className="rounded-md border border-dashed border-neutral-800 bg-neutral-950/50 px-4 py-6 text-sm text-neutral-500">
              Hozircha eslatma yo'q.
            </div>
          )}
        </div>

        {canAddNote ? (
          <div className="shrink-0 space-y-3 border-t border-neutral-800 px-4 py-3">
            <MemberPicker
              value={mentionMember}
              onChange={onMentionMemberChange}
              placeholder="@ xodimni belgilang"
              purpose="mentions"
            />
            <div className="flex gap-2">
              <Textarea
                placeholder="Yangi eslatma yozing..."
                className="min-h-[84px] resize-none rounded-md border-neutral-700 bg-neutral-950 text-sm text-neutral-100"
                value={newNote}
                onChange={(event) => onNewNoteChange(event.target.value)}
              />
              <Button
                type="button"
                aria-label="Eslatma qo'shish"
                className="h-auto shrink-0 rounded-md bg-neutral-100 text-neutral-950 hover:bg-white"
                disabled={!newNote.trim()}
                onClick={() => void onAddNote()}
              >
                <Plus className="h-5 w-5" aria-hidden="true" />
              </Button>
            </div>
          </div>
        ) : null}
      </section>

      <section className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900 text-neutral-100 shadow-2xl">
        <div className="flex shrink-0 items-center gap-2 border-b border-neutral-800 px-4 py-3">
          <ListTodo className="h-4 w-4 text-neutral-500" aria-hidden="true" />
          <h3 className="text-xs font-bold uppercase tracking-wide text-neutral-200">Vazifalar</h3>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
          {tasks.length > 0 ? (
            tasks.map((task) => (
              <div key={task.id} className="relative rounded-md border border-neutral-800 bg-neutral-950 p-3 text-sm">
                {task.status === 'pending' ? (
                  <Loader2 className="absolute right-2 top-2 h-3.5 w-3.5 animate-spin text-neutral-500" aria-hidden="true" />
                ) : null}
                <div className="flex items-start gap-2">
                  {!task.status && canCompleteTask(task) ? (
                    <button
                      type="button"
                      aria-label={task.isDone ? 'Bajarilmagan deb belgilash' : 'Bajarildi deb belgilash'}
                      className="shrink-0 text-neutral-500 hover:text-neutral-100 disabled:opacity-50"
                      disabled={togglingTaskId !== null}
                      onClick={() => void toggleTask(task)}
                    >
                      {togglingTaskId === task.id ? (
                        <Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden="true" />
                      ) : task.isDone ? (
                        <CheckCircle2 className="h-[18px] w-[18px] text-neutral-200" aria-hidden="true" />
                      ) : (
                        <Circle className="h-[18px] w-[18px]" aria-hidden="true" />
                      )}
                    </button>
                  ) : null}
                  <p
                    className={cn(
                      'min-w-0 whitespace-pre-wrap break-words pr-5 font-medium text-neutral-100',
                      task.isDone && 'text-neutral-500 line-through'
                    )}
                  >
                    {task.title || task.description || 'Vazifa'}
                  </p>
                </div>
                {task.description && task.description !== task.title ? (
                  <p className="mt-1 whitespace-pre-wrap break-words text-xs text-neutral-500">{task.description}</p>
                ) : null}
                <div className="mt-2 flex items-center justify-between gap-3 text-[10px] italic text-neutral-500">
                  <span className="truncate">{task.owner?.name || "Mas'ul belgilanmagan"}</span>
                  <span className="shrink-0">
                    {task.status === 'failed'
                      ? 'Yaratilmadi'
                      : task.isDone
                        ? 'Bajarildi'
                        : formatUzDate(task.dueAt, { time: true, year: true })}
                  </span>
                </div>
              </div>
            ))
          ) : (
            <div className="rounded-md border border-dashed border-neutral-800 bg-neutral-950/50 px-4 py-6 text-sm text-neutral-500">
              Hozircha vazifa yo'q.
            </div>
          )}
        </div>

        {canAddTask ? (
          <div className="shrink-0 space-y-3 border-t border-neutral-800 px-4 py-3">
            {canAssignTask ? (
              <MemberPicker
                value={taskOwner}
                onChange={onTaskOwnerChange}
                placeholder="Mas'ul xodimni tanlang"
                purpose="mentions"
              />
            ) : null}
            <div className="flex items-center gap-2">
              <Label htmlFor="lead-task-due-at" className="shrink-0 text-xs text-neutral-400">Muddati</Label>
              <Input
                id="lead-task-due-at"
                type="datetime-local"
                max="9999-12-31T23:59"
                className="h-9 rounded-md border-neutral-700 bg-neutral-950 text-sm text-neutral-100 [color-scheme:dark]"
                value={taskDueAt}
                onChange={(event) => onTaskDueAtChange(event.target.value)}
              />
            </div>
            <div className="flex gap-2">
              <Textarea
                placeholder="Yangi vazifa yozing..."
                className="min-h-[84px] resize-none rounded-md border-neutral-700 bg-neutral-950 text-sm text-neutral-100"
                value={newTask}
                onChange={(event) => onNewTaskChange(event.target.value)}
              />
              <Button
                type="button"
                aria-label="Vazifa qo'shish"
                className="h-auto shrink-0 rounded-md bg-neutral-100 text-neutral-950 hover:bg-white"
                // Bo'sh yoki chala yozilgan (masalan, 0027-yil) muddat bilan saqlanmaydi
                disabled={!newTask.trim() || taskDueAt < MIN_TASK_DATE}
                onClick={() => void onAddTask()}
              >
                <Plus className="h-5 w-5" aria-hidden="true" />
              </Button>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  )
}
