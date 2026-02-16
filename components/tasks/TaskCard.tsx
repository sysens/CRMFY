'use client'

import React, { useEffect, useState } from 'react'
import { Phone, Mail, MessageSquare,  CheckCircle2, Pencil, X, Save, Square, CheckSquare } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ContactPicker } from '@/components/ui/ContactPicker'
import { DealPicker } from '@/components/ui/DealPicker'
import { MemberPicker } from '@/components/ui/MemberPicker'
import { MultiMemberPicker } from '@/components/ui/MultiMemberPicker'
import { cn } from '@/lib/utils'
import type { Task } from './types'
import { Badge } from '../ui/badge'
import { Bell } from 'lucide-react'
import { logger } from '@/lib/utils/logger'

const TaskTypeIcon = ({ type }: { type: Task['type'] }) => {
  switch (type) {
    case 'call':
      return <Phone size={12} className="shrink-0" />
    case 'email':
      return <Mail size={12} className="shrink-0" />
    case 'message':
      return <MessageSquare size={12} className="shrink-0" />
    default:
      return <CheckCircle2 size={12} className="shrink-0" />
  }
}

function formatDateParts(dueAt: string) {
  const date = new Date(dueAt)
  const dateLabel = date.toLocaleDateString()
  const timeLabel = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const startOfToday = new Date()
  startOfToday.setHours(0, 0, 0, 0)
  const isOverdue = date < startOfToday
  return { dateLabel, timeLabel, isOverdue }
}

export const TaskCard = ({
  task,
  onCompleteToggle,
  onDelete,
  onUpdate,
  isSelected,
  onSelectToggle,
  isHighlighted,
}: {
  task: Task
    onCompleteToggle?: (task: Task, nextDone: boolean) => void
    onDelete?: (task: Task) => void
    onUpdate?: (task: Task, payload: Partial<Pick<Task, 'type' | 'contact' | 'deal' | 'title' | 'description' | 'owner' | 'assignees' | 'reminderAt'>>) => Promise<void>
    isSelected?: boolean
    onSelectToggle?: (id: string) => void
    isHighlighted?: boolean
  }) => {
    const { dateLabel, timeLabel, isOverdue } = formatDateParts(task.dueAt)
    const [editing, setEditing] = useState(false)
    const [saving, setSaving] = useState(false)
    const [type, setType] = useState<Task['type']>(task.type)
    const [title, setTitle] = useState(task.title || '')
    const [description, setDescription] = useState(task.description || '')
    const [contact, setContact] = useState<{ id: string; name: string | null; phone?: string | null; email?: string | null } | null>(task.contact || null)
    const [deal, setDeal] = useState<{ id: string; title: string } | null>(task.deal || null)
    const [owner, setOwner] = useState<{ id: string; name: string | null } | null>(task.owner || null)
    const [assignees, setAssignees] = useState<{ id: string; name: string | null }[]>(task.assignees || [])
    const [reminderDate, setReminderDate] = useState(task.reminderAt ? task.reminderAt.slice(0, 10) : '')
    const [reminderTime, setReminderTime] = useState(task.reminderAt ? new Date(task.reminderAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }) : '')
  
    useEffect(() => {
      setType(task.type)
      setTitle(task.title || '')
      setDescription(task.description || '')
      setContact(task.contact || null)
      setDeal(task.deal || null)
      setOwner(task.owner || null)
      setAssignees(task.assignees || [])
      setReminderDate(task.reminderAt ? task.reminderAt.slice(0, 10) : '')
      setReminderTime(task.reminderAt ? new Date(task.reminderAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }) : '')
    }, [task])

    const contactName = task.contact?.name || 'Biriktirilmagan kontakt'
    const dealLabel = task.deal?.title || (task.deal ? `Bitim ${task.deal.id}` : 'Bitim biriktirilmagan')
    const taskTitle = task.title || contactName
    const ownerName = task.owner?.name || 'Biriktirilmagan'

    const handleSave = async () => {
      if (!onUpdate) return
      setSaving(true)
      try {
        let reminderAt: string | null = null
        if (reminderDate && reminderTime) {
          reminderAt = new Date(`${reminderDate}T${reminderTime}`).toISOString()
        }

        await onUpdate(task, {
          type,
          title: title || null,
          description: description || null,
          contact: contact ? { id: contact.id, name: contact.name } : null,
          deal: deal ? { id: deal.id, title: deal.title } : null,
          owner: owner ? { id: owner.id, name: owner.name } : null,
          assignees,
          reminderAt,
        })
        setEditing(false)
      } catch (err) {
        logger.error('Vazifani tahrirlashda xatolik', err, { taskId: task.id })
      } finally {
        setSaving(false)
      }
    }

  return (
    <div className={cn(
      "bg-card border rounded-lg p-3 mb-2 shadow-sm hover:shadow-md transition-all group relative",
      isSelected ? "border-blue-500 bg-blue-50/30 dark:bg-blue-900/20" : "border-border",
      isHighlighted && "ring-2 ring-primary border-primary shadow-lg shadow-primary/20"
    )}>
      {onSelectToggle && (
        <button 
          onClick={() => onSelectToggle(task.id)}
          className={cn(
            "absolute -left-2 -top-2 z-10 p-1 rounded-full bg-background border shadow-sm transition-colors",
            isSelected ? "text-blue-600 border-blue-200 dark:border-blue-900" : "text-muted-foreground border-border opacity-0 group-hover:opacity-100"
          )}
        >
          {isSelected ? <CheckSquare size={14} fill="currentColor" className="text-white dark:text-blue-400" /> : <Square size={14} />}
          {isSelected && <div className="absolute inset-0 flex items-center justify-center text-blue-600"><CheckSquare size={14} /></div>}
        </button>
      )}

      <div className="flex items-start justify-between gap-3 mb-1">
        <div>
          <h4 className="text-sm font-semibold text-foreground hover:text-blue-600 dark:hover:text-blue-400 transition-colors uppercase leading-tight">
            {taskTitle}
          </h4>
            <div className="flex flex-col">
              <div className="text-[11px] text-blue-500 dark:text-blue-400 font-medium line-clamp-1">{dealLabel}</div>
              {task.contact && (
                <div className="text-[11px] text-muted-foreground font-normal line-clamp-1">{contactName} uchun</div>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1">
            {task.isDone ? <span className="text-[11px] font-semibold text-green-600 dark:text-green-400">Bajarildi</span> : null}
            <Button size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground" onClick={() => setEditing((v) => !v)}>
              {editing ? <X size={14} /> : <Pencil size={14} />}
            </Button>
          </div>
        </div>

      <div className={cn('text-[11px] font-medium mb-2', isOverdue && !task.isDone ? 'text-red-500 dark:text-red-400' : 'text-muted-foreground')}>
        {dateLabel}{' '}
        <span className={cn('font-normal', isOverdue && !task.isDone ? 'text-red-400 dark:text-red-500/70' : 'text-muted-foreground/70')}>
          {timeLabel}
        </span>
      </div>

      {!editing ? (
        <div className="flex flex-col gap-2">
          {task.description && (
            <div className="text-xs text-muted-foreground line-clamp-2 italic border-l-2 border-border pl-2 py-0.5">
              {task.description}
            </div>
          )}
            <div className="flex items-start gap-1.5 text-xs text-foreground">
              <span className={cn('mt-0.5', isOverdue && !task.isDone ? 'text-red-500 dark:text-red-400' : 'text-muted-foreground')}>
                <TaskTypeIcon type={task.type} />
              </span>
              <span className="font-medium capitalize">{task.type}</span>
            </div>
            {task.assignees && task.assignees.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-1">
                {task.assignees.map(a => (
                  <Badge key={a.id} variant="outline" className="text-[10px] py-0 px-1 text-muted-foreground">
                    {a.name || 'Xodim'}
                  </Badge>
                ))}
              </div>
            )}
              {task.reminderAt && !task.isDone && (
                <div className="flex items-center gap-1 text-[10px] text-orange-600 dark:text-orange-400 font-medium">
                  <Bell size={10} />
                  Eslatma: {new Date(task.reminderAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                </div>
              )}
            </div>
        ) : (
          <div className="flex flex-col gap-2 text-xs text-foreground">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] uppercase font-semibold text-muted-foreground">Nomi</span>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Vazifa nomi" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] uppercase font-semibold text-muted-foreground">Tavsif</span>
              <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Tavsif..." />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] uppercase font-semibold text-muted-foreground">Turi</span>
              <select
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground"
                value={type}
                onChange={(e) => setType(e.target.value as Task['type'])}
              >
                <option value="call">Qo'ng'iroq</option>
                <option value="meet">Uchrashuv</option>
                <option value="email">Email</option>
                <option value="message">Xabar</option>
              </select>
            </label>
            <div className="grid grid-cols-1 gap-2">
              <label className="flex flex-col gap-1">
                <span className="text-[11px] uppercase font-semibold text-muted-foreground">Kontakt</span>
                <ContactPicker value={contact} onChange={setContact} />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[11px] uppercase font-semibold text-muted-foreground">Bitim</span>
                <DealPicker value={deal} onChange={setDeal} />
              </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] uppercase font-semibold text-muted-foreground">Mas'ul</span>
                  <MemberPicker value={owner} onChange={setOwner} />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] uppercase font-semibold text-muted-foreground">Ijrochilar</span>
                  <MultiMemberPicker value={assignees} onChange={setAssignees} />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] uppercase font-semibold text-muted-foreground">Eslatma sanasi</span>
                    <Input type="date" value={reminderDate} onChange={(e) => setReminderDate(e.target.value)} />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] uppercase font-semibold text-muted-foreground">Eslatma vaqti</span>
                    <Input type="time" value={reminderTime} onChange={(e) => setReminderTime(e.target.value)} />
                  </label>
                </div>
              </div>
  
            <div className="flex items-center gap-2">
              <Button size="sm" onClick={handleSave} disabled={saving} className="gap-1 bg-blue-600 hover:bg-blue-700 text-white">
                <Save size={14} />
                {saving ? 'Saqlanmoqda...' : 'Saqlash'}
              </Button>
              <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => setEditing(false)}>
                Bekor qilish
              </Button>
            </div>
          </div>
        )}
  
        <div className="flex items-center gap-2 mt-3">
          <Button
            size="sm"
            variant={task.isDone ? 'outline' : 'secondary'}
            className={cn(task.isDone && "border-border text-muted-foreground hover:bg-accent", !task.isDone && "bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/30 border-none")}
            onClick={() => onCompleteToggle?.(task, !task.isDone)}
          >
            {task.isDone ? 'Qayta ochish' : 'Bajarildi deb belgilash'}
          </Button>
          <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => onDelete?.(task)}>
            O'chirish
          </Button>
        </div>
    </div>
  )
}
