/**
 * Task Create Form Component
 * 
 * Yangi vazifa yaratish formasi
 */

'use client'

import { useState, useEffect, useId, useRef } from 'react'
import { format } from 'date-fns'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ContactPicker } from '@/components/ui/ContactPicker'
import { DealPicker } from '@/components/ui/DealPicker'
import { MemberPicker } from '@/components/ui/MemberPicker'
import { MultiMemberPicker } from '@/components/ui/MultiMemberPicker'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'
import { useTaskPermissions } from '../hooks/useTaskPermissions'
import { validateTaskForm, hasValidationErrors, getFirstError } from '../utils/validation'
import { toast } from 'sonner'
import type { Task } from '../types'

interface TaskFormData {
  title: string
  description: string
  type: Task['type']
  dueDate: string
  dueTime: string
  contact: { id: string; name: string | null; phone?: string | null; email?: string | null } | null
  deal: { id: string; title: string } | null
  owner: { id: string; name: string | null } | null
  assignees: { id: string; name: string | null }[]
  reminderDate: string
  reminderTime: string
}

interface TaskCreateFormProps {
  form: TaskFormData
  setForm: React.Dispatch<React.SetStateAction<TaskFormData>>
  saving: boolean
  onSubmit: (e: React.FormEvent) => void
  onCancel: () => void
}

interface DateTimeFieldProps {
  type: 'date' | 'time'
  label: string
  required?: boolean
  value: string
  onChange: (value: string) => void
  error?: string
}

/** Qiymat mahalliy vaqtda `YYYY-MM-DD` / `HH:mm` ko'rinishida saqlanadi (TaskEditPanel bilan bir xil) */
function DateTimeField({ type, label, required, value, onChange, error }: DateTimeFieldProps) {
  const id = useId()

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
        {label} {required && <span className="text-red-500">*</span>}
      </label>
      <Input
        id={id}
        type={type}
        aria-required={required}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : undefined}
        className={cn(
          'h-10 rounded-xl border-neutral-200 bg-neutral-50/80 shadow-none dark:border-neutral-800 dark:bg-neutral-900/70 dark:scheme-dark',
          error && 'border-red-500'
        )}
      />
      {error && (
        <span id={`${id}-error`} className="text-xs text-red-500" role="alert">
          {error}
        </span>
      )}
    </div>
  )
}

export function TaskCreateForm({
  form,
  setForm,
  saving,
  onSubmit,
  onCancel,
}: TaskCreateFormProps) {
  const { canAssignOwner } = useTaskPermissions()
  const [errors, setErrors] = useState<ReturnType<typeof validateTaskForm>>({})
  const titleInputRef = useRef<HTMLInputElement>(null)
  const formId = useId()
  const titleId = `${formId}-title`

  // Focus management - focus first input when form opens
  useEffect(() => {
    if (titleInputRef.current) {
      setTimeout(() => {
        titleInputRef.current?.focus()
      }, 0)
    }
  }, [])

  // Forma holati sahifa yuklanganda yaratiladi: tunda ochiq qolgan sahifa kechagi kunni taklif qilmasin
  useEffect(() => {
    const today = format(new Date(), 'yyyy-MM-dd')
    setForm((prev) => (prev.dueDate && prev.dueDate < today ? { ...prev, dueDate: today } : prev))
  }, [setForm])

  const updateSchedule = (
    field: 'dueDate' | 'dueTime' | 'reminderDate' | 'reminderTime',
    value: string
  ) => {
    setForm((prev) => ({ ...prev, [field]: value }))
    setErrors((prev) => ({ ...prev, [field]: undefined }))
  }

  /** Eslatma ikki maydondan iborat: sana tanlansa vaqt 09:00 bo'ladi, sana o'chirilsa vaqt ham o'chadi */
  const updateReminderDate = (reminderDate: string) => {
    setForm((prev) => ({ ...prev, reminderDate, reminderTime: reminderDate ? prev.reminderTime || '09:00' : '' }))
    setErrors((prev) => ({ ...prev, reminderDate: undefined, reminderTime: undefined }))
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    
    // Validate form
    const validationErrors = validateTaskForm(form)
    setErrors(validationErrors)
    
    if (hasValidationErrors(validationErrors)) {
      const firstError = getFirstError(validationErrors)
      if (firstError) {
        toast.error(firstError)
      }
      return
    }
    
    // Clear errors and submit
    setErrors({})
    onSubmit(e)
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="border-b border-border/60 bg-linear-to-b from-background via-background to-muted/20"
    >
      <div className="space-y-4 px-4 py-4 md:px-5">
        <div className="space-y-1">
          <h3 className="text-base font-semibold tracking-tight">Yangi vazifa</h3>
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            Vazifa tafsilotlarini, mas&apos;ullarni va eslatma vaqtini bir joyda belgilang.
          </p>
        </div>

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
          <Card className="gap-0 border-border/60 bg-neutral-50/75 dark:bg-neutral-900/60 shadow-xs">
            <CardHeader className="gap-1 border-b border-border/60 pb-4">
              <CardTitle className="text-sm font-semibold md:text-base">
                Asosiy ma&apos;lumotlar
              </CardTitle>
              <CardDescription>
                Vazifa sarlavhasi, izoh va turini belgilang.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 pt-5">
              <div className="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
                <div className="flex flex-col gap-2">
                  <label htmlFor={titleId} className="text-xs font-medium uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                    Vazifa nomi <span className="text-red-500">*</span>
                  </label>
                  <Input
                    id={titleId}
                    ref={titleInputRef}
                    placeholder="Nima qilinishi kerak?"
                    value={form.title}
                    onChange={(e) => {
                      setForm((prev) => ({ ...prev, title: e.target.value }))
                      if (errors.title) setErrors((prev) => ({ ...prev, title: undefined }))
                    }}
                    aria-required="true"
                    aria-invalid={!!errors.title}
                    aria-describedby={errors.title ? 'title-error' : undefined}
                    className={cn(
                      'rounded-lg bg-neutral-50/90 dark:bg-neutral-950/90 shadow-none',
                      errors.title && 'border-red-500'
                    )}
                  />
                  {errors.title && (
                    <span id="title-error" className="text-xs text-red-500" role="alert">
                      {errors.title}
                    </span>
                  )}
                </div>

                <div className="flex flex-col gap-2">
                  <label htmlFor={`${formId}-type`} className="text-xs font-medium uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                    Turi
                  </label>
                  <Select
                    value={form.type}
                    onValueChange={(v) => setForm((prev) => ({ ...prev, type: v as Task['type'] }))}
                  >
                    <SelectTrigger id={`${formId}-type`} className="h-11 rounded-lg border-border/70 bg-neutral-50/90 dark:bg-neutral-950/90 shadow-none">
                      <SelectValue placeholder="Tanlang" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="call">Qo&apos;ng&apos;iroq</SelectItem>
                      <SelectItem value="meet">Uchrashuv</SelectItem>
                      <SelectItem value="email">Email</SelectItem>
                      <SelectItem value="message">Xabar</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <label htmlFor={`${formId}-description`} className="text-xs font-medium uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                  Tavsif
                </label>
                <Input
                  id={`${formId}-description`}
                  placeholder="Batafsil ma'lumot..."
                  value={form.description}
                  onChange={(e) => {
                    setForm((prev) => ({ ...prev, description: e.target.value }))
                    if (errors.description) {
                      setErrors((prev) => ({ ...prev, description: undefined }))
                    }
                  }}
                  aria-invalid={!!errors.description}
                  aria-describedby={errors.description ? 'description-error' : undefined}
                  className={cn(
                    'h-11 rounded-lg bg-neutral-50/90 dark:bg-neutral-950/90 shadow-none',
                    errors.description && 'border-red-500'
                  )}
                />
                {errors.description && (
                  <span id="description-error" className="text-xs text-red-500" role="alert">
                    {errors.description}
                  </span>
                )}
              </div>
            </CardContent>
          </Card>

          <Card className="gap-0 border-border/60 bg-neutral-50/75 dark:bg-neutral-900/60 shadow-xs">
            <CardHeader className="gap-1 border-b border-border/60 pb-4">
              <CardTitle className="text-sm font-semibold md:text-base">
                Muddat va eslatma
              </CardTitle>
              <CardDescription>
                Vazifaning bajarilish muddati va eslatma vaqtini rejalashtiring.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5 pt-5">
              <div className="grid gap-3 sm:grid-cols-2">
                <DateTimeField
                  type="date"
                  label="Muddati"
                  required
                  value={form.dueDate}
                  onChange={(value) => updateSchedule('dueDate', value)}
                  error={errors.dueDate}
                />
                <DateTimeField
                  type="time"
                  label="Vaqti"
                  value={form.dueTime}
                  onChange={(value) => updateSchedule('dueTime', value)}
                  error={errors.dueTime}
                />
              </div>

              <Separator className="bg-border/60" />

              <div className="grid gap-3 sm:grid-cols-2">
                <DateTimeField
                  type="date"
                  label="Eslatma sanasi"
                  value={form.reminderDate}
                  onChange={updateReminderDate}
                  error={errors.reminderDate}
                />
                <DateTimeField
                  type="time"
                  label="Eslatma vaqti"
                  value={form.reminderTime}
                  onChange={(value) => updateSchedule('reminderTime', value)}
                  error={errors.reminderTime}
                />
              </div>
              {form.reminderDate || form.reminderTime ? (
                <Button type="button" variant="ghost" size="sm" onClick={() => updateReminderDate('')}>
                  Eslatmani tozalash
                </Button>
              ) : null}
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-4 xl:grid-cols-2">
          <Card className="gap-0 border-border/60 bg-neutral-50/75 dark:bg-neutral-900/60 shadow-xs">
            <CardHeader className="gap-1 border-b border-border/60 pb-4">
              <CardTitle className="text-sm font-semibold md:text-base">Bog&apos;lanishlar</CardTitle>
              <CardDescription>
                Vazifani mijoz yoki bitim bilan bog&apos;lash uchun foydalaniladi.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 pt-5 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <label htmlFor={`${formId}-contact`} className="text-xs font-medium uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                  Kontakt
                </label>
                <ContactPicker
                  id={`${formId}-contact`}
                  value={form.contact}
                  onChange={(c) => setForm((prev) => ({ ...prev, contact: c }))}
                />
              </div>
              <div className="flex flex-col gap-2">
                <label htmlFor={`${formId}-deal`} className="text-xs font-medium uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                  Bitim
                </label>
                <DealPicker
                  id={`${formId}-deal`}
                  value={form.deal}
                  onChange={(d) => setForm((prev) => ({ ...prev, deal: d }))}
                />
              </div>
            </CardContent>
          </Card>

          <Card className="gap-0 border-border/60 bg-neutral-50/75 dark:bg-neutral-900/60 shadow-xs">
            <CardHeader className="gap-1 border-b border-border/60 pb-4">
              <CardTitle className="text-sm font-semibold md:text-base">
                Mas&apos;ullar va ijrochilar
              </CardTitle>
              <CardDescription>
                Egasi va bajaruvchilarni belgilang, keyin vazifani saqlang.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 pt-5 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <label htmlFor={canAssignOwner ? `${formId}-owner` : undefined} className="text-xs font-medium uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                  Mas&apos;ul
                </label>
                {canAssignOwner ? (
                  <MemberPicker
                    id={`${formId}-owner`}
                    value={form.owner}
                    onChange={(o) => setForm((prev) => ({ ...prev, owner: o }))}
                    placeholder="Tanlanmasa, sizga biriktiriladi"
                    purpose="mentions"
                  />
                ) : (
                  <p className="text-sm text-neutral-500 dark:text-neutral-400">Vazifa sizga biriktiriladi.</p>
                )}
              </div>
              <div className="flex flex-col gap-2">
                <label htmlFor={`${formId}-assignees`} className="text-xs font-medium uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                  Ijrochilar
                </label>
                <MultiMemberPicker
                  id={`${formId}-assignees`}
                  value={form.assignees}
                  onChange={(a) => setForm((prev) => ({ ...prev, assignees: a }))}
                  purpose="mentions"
                />
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="rounded-xl border border-border/60 bg-neutral-50/70 dark:bg-neutral-900/60 shadow-xs">
          <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <p className="text-sm font-medium">Saqlashdan oldin tekshirish</p>
              <p className="text-sm text-neutral-500 dark:text-neutral-400">
                Muddati majburiy. Eslatma maydonlari ixtiyoriy.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
                Bekor qilish
              </Button>
              <Button type="submit" disabled={saving} aria-busy={saving} className="min-w-36">
                {saving ? 'Saqlanmoqda...' : 'Vazifani saqlash'}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </form>
  )
}
