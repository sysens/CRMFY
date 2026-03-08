'use client'

import React, { useEffect, useState } from 'react'
import { Phone, Mail, MessageSquare, CheckCircle2, Pencil, X, Save, Square, CheckSquare, Bell } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ContactPicker } from '@/components/ui/ContactPicker'
import { DealPicker } from '@/components/ui/DealPicker'
import { MemberPicker } from '@/components/ui/MemberPicker'
import { MultiMemberPicker } from '@/components/ui/MultiMemberPicker'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import type { Task } from './types'
import { Badge } from '../ui/badge'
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
    <Card className={cn(
      "group relative mb-2 border-border/70 bg-card/95 shadow-sm transition-all hover:border-border hover:shadow-md",
      isSelected && "border-primary/50 bg-primary/5",
      isHighlighted && "border-primary ring-2 ring-primary/20 shadow-lg shadow-primary/10"
    )}>
      {onSelectToggle && (
        <button 
          onClick={() => onSelectToggle(task.id)}
          className={cn(
            "absolute -left-2 -top-2 z-10 rounded-full border bg-background p-1 shadow-sm transition-colors",
            isSelected ? "border-primary/30 text-primary" : "border-border text-muted-foreground opacity-0 group-hover:opacity-100"
          )}
        >
          {isSelected ? <CheckSquare size={14} className="fill-current" /> : <Square size={14} />}
        </button>
      )}

      <CardContent className="space-y-4 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <h4 className="text-sm font-semibold leading-tight text-foreground transition-colors">
            {taskTitle}
          </h4>
            <div className="flex flex-col gap-1">
              <div className="line-clamp-1 text-[11px] font-medium text-primary">{dealLabel}</div>
              {task.contact && (
                <div className="line-clamp-1 text-[11px] font-normal text-muted-foreground">{contactName} uchun</div>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1">
            {task.isDone ? <Badge variant="secondary">Bajarildi</Badge> : null}
            <Button size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground" onClick={() => setEditing((v) => !v)}>
              {editing ? <X size={14} /> : <Pencil size={14} />}
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className={cn(isOverdue && !task.isDone && 'border-red-500/30 text-red-600 dark:text-red-400')}>
            {dateLabel} <span className="ml-1 font-normal text-muted-foreground">{timeLabel}</span>
          </Badge>
          <Badge variant="secondary" className="capitalize">
            <TaskTypeIcon type={task.type} />
            <span className="ml-1">{task.type}</span>
          </Badge>
          <Badge variant="outline" className="font-normal">
            Mas&apos;ul: {ownerName}
          </Badge>
        </div>

        {!editing ? (
          <div className="space-y-3">
            {task.description && (
              <div className="rounded-lg border border-border/70 bg-muted/30 px-3 py-2 text-xs italic text-muted-foreground">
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
              <div className="mt-1 flex flex-wrap gap-1">
                {task.assignees.map(a => (
                  <Badge key={a.id} variant="outline" className="text-[10px] text-muted-foreground">
                    {a.name || 'Xodim'}
                  </Badge>
                ))}
              </div>
            )}
            {task.reminderAt && !task.isDone && (
              <div className="flex items-center gap-1 text-[10px] font-medium text-orange-600 dark:text-orange-400">
                <Bell size={10} />
                Eslatma: {new Date(task.reminderAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3 text-xs text-foreground">
            <div className="space-y-1">
              <Label className="text-[11px] uppercase font-semibold text-muted-foreground">Nomi</Label>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Vazifa nomi" />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] uppercase font-semibold text-muted-foreground">Tavsif</Label>
              <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Tavsif..." className="min-h-20 resize-none" />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] uppercase font-semibold text-muted-foreground">Turi</Label>
              <Select value={type} onValueChange={(value: Task['type']) => setType(value)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="call">Qo&apos;ng&apos;iroq</SelectItem>
                  <SelectItem value="meet">Uchrashuv</SelectItem>
                  <SelectItem value="email">Email</SelectItem>
                  <SelectItem value="message">Xabar</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-1 gap-3">
              <div className="space-y-1">
                <Label className="text-[11px] uppercase font-semibold text-muted-foreground">Kontakt</Label>
                <ContactPicker value={contact} onChange={setContact} />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] uppercase font-semibold text-muted-foreground">Bitim</Label>
                <DealPicker value={deal} onChange={setDeal} />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] uppercase font-semibold text-muted-foreground">Mas&apos;ul</Label>
                <MemberPicker value={owner} onChange={setOwner} />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] uppercase font-semibold text-muted-foreground">Ijrochilar</Label>
                <MultiMemberPicker value={assignees} onChange={setAssignees} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-[11px] uppercase font-semibold text-muted-foreground">Eslatma sanasi</Label>
                  <Input type="date" value={reminderDate} onChange={(e) => setReminderDate(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] uppercase font-semibold text-muted-foreground">Eslatma vaqti</Label>
                  <Input type="time" value={reminderTime} onChange={(e) => setReminderTime(e.target.value)} />
                </div>
              </div>
            </div>
  
            <div className="flex items-center gap-2">
              <Button size="sm" onClick={handleSave} disabled={saving} className="gap-1">
                <Save size={14} />
                {saving ? 'Saqlanmoqda...' : 'Saqlash'}
              </Button>
              <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => setEditing(false)}>
                Bekor qilish
              </Button>
            </div>
          </div>
        )}
  
        <div className="mt-3 flex items-center gap-2">
          <Button
            size="sm"
            variant={task.isDone ? 'outline' : 'secondary'}
            className={cn(task.isDone ? "border-border text-muted-foreground hover:bg-accent" : "bg-primary/10 text-primary hover:bg-primary/15")}
            onClick={() => onCompleteToggle?.(task, !task.isDone)}
          >
            {task.isDone ? 'Qayta ochish' : 'Bajarildi deb belgilash'}
          </Button>
          <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => onDelete?.(task)}>
            O'chirish
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
