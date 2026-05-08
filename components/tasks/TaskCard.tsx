"use client"

import { useState } from "react"
import { Bell, CheckSquare, Mail, MessageSquare, Pencil, Phone, Square, X } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { WorkflowKanbanCard } from "@/components/kanban/WorkflowKanbanCard"
import { formatTaskRatio, getInitials, toWorkflowCustomer } from "@/components/kanban/workflow-kanban-utils"
import { cn } from "@/lib/utils"
import { TaskEditPanel } from "./TaskEditPanel"
import type { Task } from "./types"

function formatDateParts(dueAt: string) {
  const date = new Date(dueAt)
  const dateLabel = Number.isNaN(date.getTime()) ? "Sana yo'q" : date.toLocaleDateString("uz-UZ", { day: "2-digit", month: "short" })
  const timeLabel = Number.isNaN(date.getTime()) ? "Vaqt yo'q" : date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  const startOfToday = new Date()
  startOfToday.setHours(0, 0, 0, 0)
  return { dateLabel, isOverdue: date < startOfToday, timeLabel }
}

function taskTypeLabel(type: Task["type"]): string {
  if (type === "call") return "Qo'ng'iroq"
  if (type === "email") return "Email"
  if (type === "message") return "Xabar"
  return "Uchrashuv"
}

function taskTypeTone(type: Task["type"]): string {
  if (type === "call") return "bg-[#FF7A3F]"
  if (type === "email") return "bg-amber-500"
  if (type === "message") return "bg-emerald-500"
  return "bg-neutral-500"
}

function TaskTypeIcon({ type }: { type: Task["type"] }) {
  if (type === "call") return <Phone className="h-3 w-3" />
  if (type === "email") return <Mail className="h-3 w-3" />
  return <MessageSquare className="h-3 w-3" />
}

export function TaskCard({
  isHighlighted,
  isSelected,
  onCompleteToggle,
  onDelete,
  onSelectToggle,
  onUpdate,
  task,
}: {
  isHighlighted?: boolean
  isSelected?: boolean
  onCompleteToggle?: (task: Task, nextDone: boolean) => void
  onDelete?: (task: Task) => void
  onSelectToggle?: (id: string) => void
  onUpdate?: (task: Task, payload: Partial<Pick<Task, "type" | "contact" | "deal" | "title" | "description" | "owner" | "assignees" | "reminderAt">>) => Promise<void>
  task: Task
}) {
  const [editing, setEditing] = useState(false)
  const { dateLabel, isOverdue, timeLabel } = formatDateParts(task.dueAt)
  const contactName = task.contact?.name || "Kontakt biriktirilmagan"
  const taskTitle = task.title || contactName
  const ownerName = task.owner?.name || "Biriktirilmagan"

  return (
    <div className="space-y-2">
      <WorkflowKanbanCard
        badges={[
          { label: taskTypeLabel(task.type), toneClassName: taskTypeTone(task.type) },
          { label: task.isDone ? "Bajarildi" : isOverdue ? "Kechikkan" : dateLabel, toneClassName: task.isDone ? "bg-emerald-500" : isOverdue ? "bg-destructive" : "bg-neutral-500" },
        ]}
        className={cn(
          isSelected && "border-orange-500/50 bg-orange-500/5",
          isHighlighted && "border-[#FF7A3F] ring-2 ring-[#FF7A3F]/20"
        )}
        corner={
          <div className="flex items-center gap-1">
            {onSelectToggle ? (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  onSelectToggle(task.id)
                }}
                onPointerDown={(event) => event.stopPropagation()}
                className={cn("text-neutral-500 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-neutral-50", isSelected && "text-orange-500")}
                aria-label="Vazifani tanlash"
              >
                {isSelected ? <CheckSquare className="h-4 w-4" /> : <Square className="h-4 w-4" />}
              </button>
            ) : null}
            {onUpdate ? (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  setEditing((value) => !value)
                }}
                onPointerDown={(event) => event.stopPropagation()}
                className="text-neutral-500 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-neutral-50"
                aria-label="Vazifani tahrirlash"
              >
                {editing ? <X className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}
              </button>
            ) : null}
          </div>
        }
        customer={toWorkflowCustomer(task.contact, "Kontakt biriktirilmagan")}
        metrics={{
          documents: task.deal ? 1 : 0,
          mentions: task.assignees?.length ?? 0,
          tasksLabel: formatTaskRatio(task.isDone ? 1 : 0, 1),
        }}
        owner={{
          avatarUrl: null,
          initials: getInitials(ownerName),
          name: ownerName,
          role: "Mas'ul",
        }}
        title={taskTitle}
        valueIcon
        valueLabel={timeLabel}
      />

      {task.description && !editing ? (
        <div className="rounded-xl border border-border/70 bg-neutral-50/50 dark:bg-neutral-950/50 px-3 py-2 text-xs italic text-neutral-500 dark:text-neutral-400 backdrop-blur">
          {task.description}
        </div>
      ) : null}

      {task.reminderAt && !task.isDone && !editing ? (
        <div className="flex items-center gap-1 text-[10px] font-medium text-[#FF7A3F]">
          <Bell size={10} />
          Eslatma: {new Date(task.reminderAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
        </div>
      ) : null}

      {editing && onUpdate ? <TaskEditPanel task={task} onUpdate={onUpdate} onCancel={() => setEditing(false)} /> : null}

      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant={task.isDone ? "outline" : "secondary"}
          className={cn("h-8 rounded-xl text-xs", task.isDone ? "text-neutral-500 dark:text-neutral-400" : "bg-[#FF7A3F]/10 text-[#FF7A3F] hover:bg-[#FF7A3F]/15")}
          onClick={() => onCompleteToggle?.(task, !task.isDone)}
        >
          <TaskTypeIcon type={task.type} />
          {task.isDone ? "Qayta ochish" : "Bajarildi"}
        </Button>
        <Button size="sm" variant="ghost" className="h-8 rounded-xl text-xs text-neutral-500 dark:text-neutral-400" onClick={() => onDelete?.(task)}>
          O'chirish
        </Button>
        {task.deal ? <Badge variant="outline" className="ml-auto max-w-28 truncate rounded-md text-[10px]">{task.deal.title}</Badge> : null}
      </div>
    </div>
  )
}
