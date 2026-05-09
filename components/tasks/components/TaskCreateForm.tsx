/**
 * Task Create Form Component
 * 
 * Yangi vazifa yaratish formasi
 */

'use client'

import { useState, useEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ContactPicker } from '@/components/ui/ContactPicker'
import { DealPicker } from '@/components/ui/DealPicker'
import { MemberPicker } from '@/components/ui/MemberPicker'
import { MultiMemberPicker } from '@/components/ui/MultiMemberPicker'
import { ScheduleDate } from '@/components/ui/schedule-date'
import { SplitToEdit } from '@/components/ui/split-to-edit'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { CalendarDays } from 'lucide-react'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'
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

interface PresetDatePickerProps {
  label: string
  required?: boolean
  value: string
  onChange: (value: string) => void
  error?: string
  onErrorClear?: () => void
}

interface TimePickerProps {
  label: string
  value: string
  onChange: (value: string) => void
  error?: string
  onErrorClear?: () => void
}

function TimePicker({ label, value, onChange, error, onErrorClear }: TimePickerProps) {
  const [initialHours, initialMinutes] = value.split(':').map((part) => Number.parseInt(part, 10))
  const safeHours = Number.isFinite(initialHours) ? Math.min(23, Math.max(0, initialHours)) : 9
  const safeMinutes = Number.isFinite(initialMinutes) ? Math.min(59, Math.max(0, initialMinutes)) : 0
  const formatTime = (hours: number, minutes: number) =>
    `${String(Math.min(23, Math.max(0, hours))).padStart(2, '0')}:${String(
      Math.min(59, Math.max(0, minutes))
    ).padStart(2, '0')}`

  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400">{label}</span>
      <div
        className={cn(
          'flex min-h-9 min-w-0 items-center overflow-visible rounded-xl border border-neutral-200 bg-neutral-50/80 px-1.5 dark:border-neutral-800 dark:bg-neutral-900/70',
          error && 'border-red-500'
        )}
        aria-invalid={!!error}
      >
        <SplitToEdit
          key={`${safeHours}:${safeMinutes}`}
          compact
          initialHours={safeHours}
          initialMinutes={safeMinutes}
          onSave={(hours, minutes) => {
            onChange(formatTime(hours, minutes))
            if (onErrorClear) onErrorClear()
          }}
        />
      </div>
      {error && (
        <span className="text-xs text-red-500" role="alert">
          {error}
        </span>
      )}
    </div>
  )
}

function PresetDatePicker({
  label,
  required,
  value,
  onChange,
  error,
  onErrorClear,
}: PresetDatePickerProps) {
  const [open, setOpen] = useState(false)
  const selectedDate = value ? new Date(value) : null
  const handleApply = (range: { start: Date | null; end: Date | null }) => {
    const selected = range.start ?? range.end
    if (!selected) return
    const iso = selected.toISOString().slice(0, 10)
    onChange(iso)
    if (onErrorClear) onErrorClear()
    setOpen(false)
  }

  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-neutral-500 dark:text-neutral-400 font-medium">
        {label} {required && <span className="text-red-500">*</span>}
      </span>
      <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o && onErrorClear) onErrorClear() }}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            className={cn(
              'h-10 w-full justify-start rounded-xl border-neutral-200 bg-neutral-50/80 text-left font-normal dark:border-neutral-800 dark:bg-neutral-900/70',
              error && 'border-red-500',
              !value && 'text-neutral-500 dark:text-neutral-400'
            )}
            aria-invalid={!!error}
          >
            <CalendarDays className="mr-2 h-4 w-4 shrink-0" />
            {value || 'Sanani tanlang'}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          className="z-80 w-[min(92vw,780px)] border-none bg-transparent p-0 shadow-none"
          align="start"
          side="bottom"
          sideOffset={8}
          collisionPadding={16}
        >
          <ScheduleDate
            initialDate={selectedDate}
            onApply={handleApply}
            onCancel={() => setOpen(false)}
          />
        </PopoverContent>
      </Popover>
      {error && (
        <span className="text-xs text-red-500" role="alert">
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
  const [errors, setErrors] = useState<ReturnType<typeof validateTaskForm>>({})
  const titleInputRef = useRef<HTMLInputElement>(null)

  // Focus management - focus first input when form opens
  useEffect(() => {
    if (titleInputRef.current) {
      setTimeout(() => {
        titleInputRef.current?.focus()
      }, 0)
    }
  }, [])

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
      className="border-b border-border/60 bg-gradient-to-b from-background via-background to-muted/20"
    >
      <div className="space-y-4 px-4 py-4 md:px-5">
        <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
          <div className="space-y-1">
            <h3 className="text-base font-semibold tracking-tight">Yangi vazifa</h3>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              Vazifa tafsilotlarini, mas&apos;ullarni va eslatma vaqtini bir joyda belgilang.
            </p>
          </div>
          <div className="inline-flex items-center rounded-lg border border-border/60 bg-neutral-50/70 dark:bg-neutral-900/60 px-3 py-2 text-xs text-neutral-500 dark:text-neutral-400 shadow-xs">
            Maydonlar mavjud oqim bilan ishlaydi, faqat ko&apos;rinish yangilandi.
          </div>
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
                  <span className="text-xs font-medium uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                    Vazifa nomi <span className="text-red-500">*</span>
                  </span>
                  <Input
                    ref={titleInputRef}
                    placeholder="Nima qilinishi kerak?"
                    value={form.title}
                    onChange={(e) => {
                      setForm((prev) => ({ ...prev, title: e.target.value }))
                      if (errors.title) setErrors((prev) => ({ ...prev, title: undefined }))
                    }}
                    required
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
                  <span className="text-xs font-medium uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                    Turi
                  </span>
                  <Select
                    value={form.type}
                    onValueChange={(v) => setForm((prev) => ({ ...prev, type: v as Task['type'] }))}
                  >
                    <SelectTrigger className="h-11 rounded-lg border-border/70 bg-neutral-50/90 dark:bg-neutral-950/90 shadow-none">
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
                <span className="text-xs font-medium uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                  Tavsif
                </span>
                <Input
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
                <PresetDatePicker
                  label="Muddati"
                  required
                  value={form.dueDate}
                  onChange={(value) => {
                    setForm((prev) => ({ ...prev, dueDate: value }))
                  }}
                  error={errors.dueDate}
                  onErrorClear={() => setErrors((prev) => ({ ...prev, dueDate: undefined }))}
                />
                <TimePicker
                  label="Vaqti"
                  value={form.dueTime}
                  onChange={(v) => setForm((prev) => ({ ...prev, dueTime: v }))}
                  error={errors.dueTime}
                  onErrorClear={() => setErrors((prev) => ({ ...prev, dueTime: undefined }))}
                />
              </div>

              <Separator className="bg-border/60" />

              <div className="grid gap-3 sm:grid-cols-2">
                <PresetDatePicker
                  label="Eslatma sanasi"
                  value={form.reminderDate}
                  onChange={(value) => {
                    setForm((prev) => ({ ...prev, reminderDate: value }))
                  }}
                  error={errors.reminderDate}
                  onErrorClear={() =>
                    setErrors((prev) => ({ ...prev, reminderDate: undefined }))
                  }
                />
                <TimePicker
                  label="Eslatma vaqti"
                  value={form.reminderTime}
                  onChange={(v) => setForm((prev) => ({ ...prev, reminderTime: v }))}
                  error={errors.reminderTime}
                  onErrorClear={() =>
                    setErrors((prev) => ({ ...prev, reminderTime: undefined }))
                  }
                />
              </div>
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
                <span className="text-xs font-medium uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                  Kontakt
                </span>
                <ContactPicker
                  value={form.contact}
                  onChange={(c) => setForm((prev) => ({ ...prev, contact: c }))}
                />
              </div>
              <div className="flex flex-col gap-2">
                <span className="text-xs font-medium uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                  Bitim
                </span>
                <DealPicker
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
                <span className="text-xs font-medium uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                  Mas&apos;ul
                </span>
                <MemberPicker
                  value={form.owner}
                  onChange={(o) => setForm((prev) => ({ ...prev, owner: o }))}
                />
              </div>
              <div className="flex flex-col gap-2">
                <span className="text-xs font-medium uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                  Ijrochilar
                </span>
                <MultiMemberPicker
                  value={form.assignees}
                  onChange={(a) => setForm((prev) => ({ ...prev, assignees: a }))}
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
                Muddati majburiy. Eslatma maydonlari ixtiyoriy va joriy pickerlar bilan ishlaydi.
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
