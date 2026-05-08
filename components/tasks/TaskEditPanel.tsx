"use client"

import { useEffect, useState, type ReactNode } from "react"
import { Save } from "lucide-react"

import { Button } from "@/components/ui/button"
import { ContactPicker } from "@/components/ui/ContactPicker"
import { DealPicker } from "@/components/ui/DealPicker"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { MemberPicker } from "@/components/ui/MemberPicker"
import { MultiMemberPicker } from "@/components/ui/MultiMemberPicker"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { logger } from "@/lib/utils/logger"
import type { Task } from "./types"

interface TaskEditPanelProps {
  onCancel: () => void
  onUpdate: (task: Task, payload: Partial<Pick<Task, "type" | "contact" | "deal" | "title" | "description" | "owner" | "assignees" | "reminderAt">>) => Promise<void>
  task: Task
}

export function TaskEditPanel({ onCancel, onUpdate, task }: TaskEditPanelProps) {
  const [saving, setSaving] = useState(false)
  const [type, setType] = useState<Task["type"]>(task.type)
  const [title, setTitle] = useState(task.title || "")
  const [description, setDescription] = useState(task.description || "")
  const [contact, setContact] = useState<{ id: string; name: string | null; phone?: string | null; email?: string | null } | null>(task.contact || null)
  const [deal, setDeal] = useState<{ id: string; title: string } | null>(task.deal || null)
  const [owner, setOwner] = useState<{ id: string; name: string | null } | null>(task.owner || null)
  const [assignees, setAssignees] = useState<{ id: string; name: string | null }[]>(task.assignees || [])
  const [reminderDate, setReminderDate] = useState(task.reminderAt ? task.reminderAt.slice(0, 10) : "")
  const [reminderTime, setReminderTime] = useState(task.reminderAt ? new Date(task.reminderAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }) : "")

  useEffect(() => {
    setType(task.type)
    setTitle(task.title || "")
    setDescription(task.description || "")
    setContact(task.contact || null)
    setDeal(task.deal || null)
    setOwner(task.owner || null)
    setAssignees(task.assignees || [])
    setReminderDate(task.reminderAt ? task.reminderAt.slice(0, 10) : "")
    setReminderTime(task.reminderAt ? new Date(task.reminderAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }) : "")
  }, [task])

  const handleSave = async () => {
    setSaving(true)
    try {
      const reminderAt = reminderDate && reminderTime ? new Date(`${reminderDate}T${reminderTime}`).toISOString() : null
      await onUpdate(task, {
        assignees,
        contact: contact ? { id: contact.id, name: contact.name } : null,
        deal: deal ? { id: deal.id, title: deal.title } : null,
        description: description || null,
        owner: owner ? { id: owner.id, name: owner.name } : null,
        reminderAt,
        title: title || null,
        type,
      })
      onCancel()
    } catch (error) {
      logger.error("Vazifani tahrirlashda xatolik", error, { taskId: task.id })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-3 rounded-2xl border border-border/70 bg-neutral-50/72 dark:bg-neutral-950/72 p-4 text-xs shadow-sm backdrop-blur-xl">
      <Field label="Nomi">
        <Input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Vazifa nomi" />
      </Field>
      <Field label="Tavsif">
        <Textarea value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Tavsif..." className="min-h-20 resize-none" />
      </Field>
      <Field label="Turi">
        <Select value={type} onValueChange={(value) => setType(value as Task["type"])}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="call">Qo'ng'iroq</SelectItem>
            <SelectItem value="meet">Uchrashuv</SelectItem>
            <SelectItem value="email">Email</SelectItem>
            <SelectItem value="message">Xabar</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      <Field label="Kontakt"><ContactPicker value={contact} onChange={setContact} /></Field>
      <Field label="Bitim"><DealPicker value={deal} onChange={setDeal} /></Field>
      <Field label="Mas'ul"><MemberPicker value={owner} onChange={setOwner} /></Field>
      <Field label="Ijrochilar"><MultiMemberPicker value={assignees} onChange={setAssignees} /></Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Eslatma sanasi">
          <Input type="date" value={reminderDate} onChange={(event) => setReminderDate(event.target.value)} />
        </Field>
        <Field label="Eslatma vaqti">
          <Input type="time" value={reminderTime} onChange={(event) => setReminderTime(event.target.value)} />
        </Field>
      </div>
      <div className="flex items-center gap-2">
        <Button size="sm" onClick={() => void handleSave()} disabled={saving} className="gap-1">
          <Save size={14} />
          {saving ? "Saqlanmoqda..." : "Saqlash"}
        </Button>
        <Button size="sm" variant="ghost" className="text-neutral-500 dark:text-neutral-400" onClick={onCancel}>
          Bekor qilish
        </Button>
      </div>
    </div>
  )
}

function Field({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div className="space-y-1">
      <Label className="text-[11px] font-semibold uppercase text-neutral-500 dark:text-neutral-400">{label}</Label>
      {children}
    </div>
  )
}
