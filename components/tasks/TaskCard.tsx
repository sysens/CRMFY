"use client"

import { useState } from "react"
import { Bell, CalendarDays, CheckSquare, Mail, MessageSquare, Pencil, Phone, Square, X } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { WorkflowKanbanCard } from "@/components/kanban/WorkflowKanbanCard"
import { formatTaskRatio, getInitials, toWorkflowCustomer } from "@/components/kanban/workflow-kanban-utils"
import { formatUzDate } from "@/lib/shared/uz-date"
import { cn } from "@/lib/utils"
import { stopCardDrag, TaskEditPanel } from "./TaskEditPanel"
import type { Task, TaskUpdatePayload } from "./types"

function formatDateParts(dueAt: string) {
  const date = new Date(dueAt)
  const dateLabel = Number.isNaN(date.getTime()) ? "Sana yo'q" : formatUzDate(date)
  const timeLabel = Number.isNaN(date.getTime()) ? "Vaqt yo'q" : date.toLocaleTimeString("uz-UZ", { hour: "2-digit", minute: "2-digit" })
  return { dateLabel, isOverdue: date < new Date(), timeLabel }
}

function taskTypeLabel(type: Task["type"]): string {
  if (type === "call") return "Qo'ng'iroq"
  if (type === "email") return "Email"
  if (type === "message") return "Xabar"
  return "Uchrashuv"
}

function taskTypeTone(type: Task["type"]): string {
  // Oq yozuv o'qilishi uchun to'q ranglar
  if (type === "call") return "bg-orange-700"
  if (type === "email") return "bg-amber-700"
  if (type === "message") return "bg-emerald-700"
  return "bg-neutral-500"
}

function TaskTypeIcon({ type }: { type: Task["type"] }) {
  if (type === "call") return <Phone className="h-3 w-3" />
  if (type === "email") return <Mail className="h-3 w-3" />
  if (type === "message") return <MessageSquare className="h-3 w-3" />
  return <CalendarDays className="h-3 w-3" />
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
  onUpdate?: (task: Task, payload: TaskUpdatePayload) => Promise<boolean>
  task: Task
}) {
  const [editing, setEditing] = useState(false)
  const { dateLabel, isOverdue, timeLabel } = formatDateParts(task.dueAt)
  // Liddan yaratilgan vazifada kontakt bo'lmaydi — lidning nomi ko'rsatiladi
  const customer = task.contact ?? (task.lead ? { name: task.lead.name || task.lead.title } : null)
  const taskTitle = task.title || customer?.name || "Kontakt biriktirilmagan"
  const ownerName = task.owner?.name || "Biriktirilmagan"

  return (
    <div className="space-y-2">
      <WorkflowKanbanCard
        badges={[
          { label: taskTypeLabel(task.type), toneClassName: taskTypeTone(task.type) },
          { label: task.isDone ? "Bajarildi" : isOverdue ? `Kechikkan, ${dateLabel}` : dateLabel, toneClassName: task.isDone ? "bg-emerald-700" : isOverdue ? "bg-red-700" : "bg-neutral-500" },
        ]}
        className={cn(
          // Belgilagandan keyin kursor kartada turadi: hover ranglari tanlovni yashirmasin
          isSelected &&
            "border-primary/50 bg-primary/5 hover:border-primary/50 hover:bg-primary/5 dark:border-primary/50 dark:bg-primary/5 dark:hover:bg-primary/5",
          isHighlighted && "border-primary ring-2 ring-primary/20"
        )}
        corner={
          // Barmoq uchun 32px, manfiy chet esa kartani kattalashtirmaydi
          <div className="-m-2 flex items-center" {...stopCardDrag}>
            {onSelectToggle ? (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  onSelectToggle(task.id)
                }}
                className={cn("p-2 text-neutral-500 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-neutral-50", isSelected && "text-primary dark:text-primary")}
                aria-label="Vazifani tanlash"
                aria-pressed={Boolean(isSelected)}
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
                className="p-2 text-neutral-500 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-neutral-50"
                aria-label="Vazifani tahrirlash"
              >
                {editing ? <X className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}
              </button>
            ) : null}
          </div>
        }
        customer={toWorkflowCustomer(customer, "Kontaktsiz")}
        metrics={{ tasksLabel: formatTaskRatio(task.isDone ? 1 : 0, 1) }}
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
        <div className="flex items-center gap-1 text-[10px] font-medium text-primary-strong">
          <Bell size={10} />
          Eslatma: {formatUzDate(task.reminderAt, { time: true })}
        </div>
      ) : null}

      {editing && onUpdate ? <TaskEditPanel task={task} onUpdate={onUpdate} onCancel={() => setEditing(false)} /> : null}

      <div className="flex items-center gap-2">
        {onCompleteToggle ? (
          <Button
            size="sm"
            variant={task.isDone ? "outline" : "secondary"}
            className={cn("h-8 rounded-xl text-xs", task.isDone ? "text-neutral-500 dark:text-neutral-400" : "bg-primary/10 text-primary-strong hover:bg-primary/15")}
            onClick={() => onCompleteToggle(task, !task.isDone)}
          >
            <TaskTypeIcon type={task.type} />
            {task.isDone ? "Qayta ochish" : "Bajarildi"}
          </Button>
        ) : null}
        {onDelete ? (
          <Button size="sm" variant="ghost" className="h-8 rounded-xl text-xs text-neutral-500 dark:text-neutral-400" onClick={() => onDelete(task)}>
            O'chirish
          </Button>
        ) : null}
        {task.deal ? <Badge variant="outline" className="ml-auto block max-w-28 truncate rounded-md text-[10px]">{task.deal.title}</Badge> : null}
      </div>
    </div>
  )
}
