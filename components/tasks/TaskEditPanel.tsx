"use client"

import { useEffect, useId, useState, type ReactNode, type SyntheticEvent } from "react"
import { Loader2, Save } from "lucide-react"
import { toast } from "sonner"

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
import { useTaskPermissions } from "./hooks/useTaskPermissions"
import type { Task, TaskUpdatePayload } from "./types"
import { MIN_TASK_DATE, taskDescriptionLengthError, taskTitleLengthError } from "./utils/validation"

const stopPropagation = (event: SyntheticEvent) => event.stopPropagation()

/** Karta ichidagi tugma va maydonlarda bosish kartani sudrashni boshlamasin (MouseSensor va TouchSensor) */
export const stopCardDrag = { onMouseDown: stopPropagation, onTouchStart: stopPropagation }

interface TaskEditPanelProps {
  onCancel: () => void
  /** Faqat o'zgargan maydonlar yuboriladi; muvaffaqiyatli bo'lsa true qaytaradi */
  onUpdate: (task: Task, payload: TaskUpdatePayload) => Promise<boolean>
  task: Task
}

type ContactValue = { id: string; name: string | null; phone?: string | null; email?: string | null }
type DealValue = { id: string; title: string }
type MemberValue = { id: string; name: string | null }

export interface TaskFormState {
  type: Task["type"]
  title: string
  description: string
  contact: ContactValue | null
  deal: DealValue | null
  owner: MemberValue | null
  assignees: MemberValue[]
  dueDate: string
  dueTime: string
  reminderDate: string
  reminderTime: string
}

function pad(value: number): string {
  return String(value).padStart(2, "0")
}

/** ISO lahzani brauzer mahalliy sanasiga (YYYY-MM-DD) o'giradi */
function toLocalDateInput(iso: string | null | undefined): string {
  if (!iso) return ""
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ""
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** ISO lahzani brauzer mahalliy vaqtiga (HH:mm) o'giradi */
function toLocalTimeInput(iso: string | null | undefined): string {
  if (!iso) return ""
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ""
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function fromLocalInputs(date: string, time: string): string | null {
  if (!date) return null
  const parsed = new Date(`${date}T${time || "09:00"}`)
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString()
}

function toFormState(task: Task): TaskFormState {
  return {
    type: task.type,
    title: task.title || "",
    description: task.description || "",
    contact: task.contact || null,
    deal: task.deal || null,
    owner: task.owner || null,
    assignees: task.assignees || [],
    dueDate: toLocalDateInput(task.dueAt),
    dueTime: toLocalTimeInput(task.dueAt),
    reminderDate: toLocalDateInput(task.reminderAt),
    reminderTime: toLocalTimeInput(task.reminderAt),
  }
}

function sameIds(a: { id: string }[], b: { id: string }[]): boolean {
  if (a.length !== b.length) return false
  const ids = new Set(a.map((item) => item.id))
  return b.every((item) => ids.has(item.id))
}

function sameInstant(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = a ? new Date(a).getTime() : null
  const right = b ? new Date(b).getTime() : null
  return left === right
}

/** Maydonlar daqiqagacha aniq: soniyasi bor vaqtga (masalan, robot yaratgan) tegilmasa — u o'zgarmagan */
function isTimeChanged(date: string, time: string, original: string | null | undefined): boolean {
  if (date === toLocalDateInput(original) && time === toLocalTimeInput(original)) return false
  return !sameInstant(fromLocalInputs(date, time), original)
}

/**
 * Asl vazifa bilan solishtirib faqat o'zgargan maydonlarni qaytaradi.
 * Shu tufayli tahrirlash ijrochilar/eslatma kabi maydonlarni tasodifan o'chirmaydi.
 */
export function buildTaskUpdateDiff(original: Task, form: TaskFormState): TaskUpdatePayload | { error: string } {
  const payload: TaskUpdatePayload = {}

  if (form.type !== original.type) payload.type = form.type

  const nextTitle = form.title.trim()
  if (nextTitle !== (original.title || "").trim()) {
    const titleError = nextTitle ? taskTitleLengthError(nextTitle) : "Vazifa nomini kiriting"
    if (titleError) return { error: titleError }
    payload.title = nextTitle
  }

  const nextDescription = form.description.trim()
  if (nextDescription !== (original.description || "").trim()) {
    const descriptionError = taskDescriptionLengthError(nextDescription)
    if (descriptionError) return { error: descriptionError }
    payload.description = nextDescription || null
  }

  if ((form.contact?.id ?? null) !== (original.contact?.id ?? null)) payload.contactId = form.contact?.id ?? null
  if ((form.deal?.id ?? null) !== (original.deal?.id ?? null)) payload.dealId = form.deal?.id ?? null

  const originalOwnerId = original.owner?.id ?? original.ownerId ?? null
  if ((form.owner?.id ?? null) !== originalOwnerId) {
    // Mas'ul majburiy maydon — server null qabul qilmaydi
    if (!form.owner) return { error: "Mas'ul xodimni tanlang" }
    payload.ownerId = form.owner.id
  }

  if (!sameIds(form.assignees, original.assignees || [])) {
    payload.assigneeIds = form.assignees.map((assignee) => assignee.id)
  }

  if (!form.dueDate) return { error: "Muddat sanasini kiriting" }
  if (!form.dueTime) return { error: "Muddat vaqtini kiriting" }
  const nextDueAt = fromLocalInputs(form.dueDate, form.dueTime)
  if (!nextDueAt || form.dueDate < MIN_TASK_DATE) return { error: "Muddat noto'g'ri" }
  if (isTimeChanged(form.dueDate, form.dueTime, original.dueAt)) payload.dueAt = nextDueAt

  if (form.reminderTime && !form.reminderDate) return { error: "Eslatma sanasini kiriting" }
  if (form.reminderDate && !form.reminderTime) return { error: "Eslatma vaqtini kiriting" }
  const nextReminderAt = form.reminderDate ? fromLocalInputs(form.reminderDate, form.reminderTime) : null
  if (form.reminderDate && (!nextReminderAt || form.reminderDate < MIN_TASK_DATE)) return { error: "Eslatma vaqti noto'g'ri" }
  if (isTimeChanged(form.reminderDate, form.reminderTime, original.reminderAt)) {
    if (nextReminderAt && new Date(nextReminderAt) >= new Date(nextDueAt)) {
      return { error: "Eslatma vaqti vazifa muddatidan oldin bo'lishi kerak" }
    }
    if (nextReminderAt && new Date(nextReminderAt) < new Date()) return { error: "Eslatma vaqti o'tib ketgan" }
    payload.reminderAt = nextReminderAt
  }

  return payload
}

/** Muddat o'zgardi, eslatmaga tegilmadi — server eslatmani ham shuncha suradi */
function isReminderShifted(original: Task, form: TaskFormState): boolean {
  return Boolean(
    original.reminderAt &&
      !isTimeChanged(form.reminderDate, form.reminderTime, original.reminderAt) &&
      isTimeChanged(form.dueDate, form.dueTime, original.dueAt)
  )
}

export function TaskEditPanel({ onCancel, onUpdate, task }: TaskEditPanelProps) {
  const { canAssignOwner, canEditAssignees } = useTaskPermissions()
  const [saving, setSaving] = useState(false)
  const [loadingDetails, setLoadingDetails] = useState(true)
  // Ro'yxat elementida barcha maydonlar bo'lmasligi mumkin — to'liq vazifani yuklaymiz
  const [original, setOriginal] = useState<Task>(task)
  const [form, setForm] = useState<TaskFormState>(() => toFormState(task))

  // Qidiruv yoki qayta yuklash shu vazifaning yangi obyektini beradi — faqat id o'zgarsa qayta yuklanadi
  const taskId = task.id
  useEffect(() => {
    const controller = new AbortController()

    fetch(`/api/tasks/${taskId}`, { signal: controller.signal, credentials: "include" })
      .then(async (res) => {
        if (!res.ok) throw new Error(`Vazifani yuklashda xatolik (${res.status})`)
        const data = (await res.json()) as { task?: Task }
        if (data.task && !controller.signal.aborted) {
          setOriginal(data.task)
          setForm(toFormState(data.task))
        }
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return
        logger.error("Vazifa tafsilotlarini yuklashda xatolik", error, { taskId })
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingDetails(false)
      })

    return () => controller.abort()
  }, [taskId])

  const updateForm = <K extends keyof TaskFormState>(key: K, value: TaskFormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  /** Yaratish formasi bilan bir xil: sana tanlansa vaqt 09:00 bo'ladi, sana o'chirilsa vaqt ham o'chadi */
  const updateReminderDate = (reminderDate: string) => {
    setForm((current) => ({ ...current, reminderDate, reminderTime: reminderDate ? current.reminderTime || "09:00" : "" }))
  }

  const handleSave = async () => {
    const diff = buildTaskUpdateDiff(original, form)
    if ("error" in diff) {
      toast.error(diff.error)
      return
    }
    if (Object.keys(diff).length === 0) {
      onCancel()
      return
    }

    setSaving(true)
    try {
      const ok = await onUpdate(original, diff)
      if (ok) onCancel()
    } catch (error) {
      logger.error("Vazifani tahrirlashda xatolik", error, { taskId: task.id })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      data-task-editing
      // z-10: backdrop-blur alohida qatlam ochadi, usiz tanlash ro'yxatini keyingi karta yopib qo'yadi
      className="relative z-10 space-y-3 rounded-2xl border border-border/70 bg-neutral-50/72 dark:bg-neutral-950/72 p-4 text-xs shadow-sm backdrop-blur-xl"
      {...stopCardDrag}
    >
      {loadingDetails ? (
        <div className="flex items-center gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
          <Loader2 size={12} className="animate-spin" />
          Vazifa ma'lumotlari yuklanmoqda...
        </div>
      ) : null}
      {/* Yuklanish tugaguncha yozilgan matn kelgan javob bilan almashib ketmasin */}
      <fieldset disabled={loadingDetails} className="min-w-0 space-y-3">
        <Field label="Nomi">
          {(id) => <Input id={id} value={form.title} onChange={(event) => updateForm("title", event.target.value)} placeholder="Vazifa nomi" />}
        </Field>
        <Field label="Tavsif">
          {(id) => <Textarea id={id} value={form.description} onChange={(event) => updateForm("description", event.target.value)} placeholder="Tavsif..." className="min-h-20 resize-none" />}
        </Field>
        <Field label="Turi">
          {/* Radix ro'yxati pointerdown'da ochiladi — fieldset uni to'xtatmaydi */}
          {(id) => (
            <Select value={form.type} onValueChange={(value) => updateForm("type", value as Task["type"])} disabled={loadingDetails}>
              <SelectTrigger id={id}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="call">Qo'ng'iroq</SelectItem>
                <SelectItem value="meet">Uchrashuv</SelectItem>
                <SelectItem value="email">Email</SelectItem>
                <SelectItem value="message">Xabar</SelectItem>
              </SelectContent>
            </Select>
          )}
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Muddat sanasi">
            {(id) => <Input id={id} type="date" value={form.dueDate} onChange={(event) => updateForm("dueDate", event.target.value)} />}
          </Field>
          <Field label="Muddat vaqti">
            {(id) => <Input id={id} type="time" value={form.dueTime} onChange={(event) => updateForm("dueTime", event.target.value)} />}
          </Field>
        </div>
        <Field label="Kontakt">{(id) => <ContactPicker id={id} value={form.contact} onChange={(value) => updateForm("contact", value)} />}</Field>
        <Field label="Bitim">{(id) => <DealPicker id={id} value={form.deal} onChange={(value) => updateForm("deal", value)} />}</Field>
        <Field label="Mas'ul">
          {(id) => canAssignOwner ? (
            <MemberPicker id={id} value={form.owner} onChange={(value) => updateForm("owner", value)} purpose="mentions" />
          ) : (
            <Input id={id} value={form.owner?.name || "Nomsiz"} disabled />
          )}
        </Field>
        <Field label="Ijrochilar">
          {(id) => canEditAssignees(original) ? (
            <MultiMemberPicker id={id} value={form.assignees} onChange={(value) => updateForm("assignees", value)} purpose="mentions" />
          ) : (
            <Input id={id} value={form.assignees.map((assignee) => assignee.name || "Nomsiz").join(", ") || "Yo'q"} disabled />
          )}
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Eslatma sanasi">
            {(id) => <Input id={id} type="date" value={form.reminderDate} onChange={(event) => updateReminderDate(event.target.value)} />}
          </Field>
          <Field label="Eslatma vaqti">
            {(id) => <Input id={id} type="time" value={form.reminderTime} onChange={(event) => updateForm("reminderTime", event.target.value)} />}
          </Field>
        </div>
        {isReminderShifted(original, form) ? (
          <p className="text-[11px] text-neutral-500 dark:text-neutral-400">Eslatma ham muddat bilan birga suriladi.</p>
        ) : null}
      </fieldset>
      <div className="flex items-center gap-2">
        <Button size="sm" onClick={() => void handleSave()} disabled={saving || loadingDetails} className="gap-1">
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

function Field({ children, label }: { children: (id: string) => ReactNode; label: string }) {
  const id = useId()
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-[11px] font-semibold uppercase text-neutral-500 dark:text-neutral-400">{label}</Label>
      {children(id)}
    </div>
  )
}
