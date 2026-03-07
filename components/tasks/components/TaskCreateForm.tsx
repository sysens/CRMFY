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
import { Calendar } from '@/components/ui/calendar'
import { Card, CardContent, CardFooter } from '@/components/ui/card'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { addDays } from 'date-fns'
import { uz } from 'date-fns/locale'
import { CalendarIcon, Clock } from 'lucide-react'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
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
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let next = e.target.value.replace(/[^\d]/g, '')

    if (next.length > 4) {
      next = next.slice(0, 4)
    }

    if (next.length >= 3) {
      next = `${next.slice(0, 2)}:${next.slice(2)}`
    }

    onChange(next)
    if (onErrorClear) onErrorClear()
  }

  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground font-medium">{label}</span>
      <div className="relative">
        <Clock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 shrink-0 text-muted-foreground pointer-events-none" />
        <Input
          type="text"
          inputMode="numeric"
          value={value}
          onChange={handleChange}
          placeholder="HH:MM"
          className={cn('h-10 pl-9', error && 'border-red-500')}
          aria-invalid={!!error}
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
  const baseDate = value ? new Date(value) : new Date()
  const [open, setOpen] = useState(false)
  const [date, setDate] = useState<Date | undefined>(baseDate)
  const [currentMonth, setCurrentMonth] = useState<Date>(
    new Date(baseDate.getFullYear(), baseDate.getMonth(), 1)
  )

  const handleSelect = (selected: Date | undefined) => {
    if (!selected) return
    setDate(selected)
    const iso = selected.toISOString().slice(0, 10)
    onChange(iso)
    if (onErrorClear) onErrorClear()
    setCurrentMonth(new Date(selected.getFullYear(), selected.getMonth(), 1))
    setOpen(false)
  }

  const handlePresetClick = (days: number) => {
    const newDate = addDays(new Date(), days)
    setDate(newDate)
    const iso = newDate.toISOString().slice(0, 10)
    onChange(iso)
    if (onErrorClear) onErrorClear()
    setCurrentMonth(new Date(newDate.getFullYear(), newDate.getMonth(), 1))
    setOpen(false)
  }

  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground font-medium">
        {label} {required && <span className="text-red-500">*</span>}
      </span>
      <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o && onErrorClear) onErrorClear() }}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            className={cn(
              'w-full justify-start text-left font-normal h-10',
              error && 'border-red-500',
              !value && 'text-muted-foreground'
            )}
            aria-invalid={!!error}
          >
            <CalendarIcon className="mr-2 h-4 w-4 shrink-0" />
            {value || 'Sanani tanlang'}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          className="z-[80] w-auto p-0"
          align="start"
          side="bottom"
          sideOffset={8}
          collisionPadding={16}
        >
          <Card className="w-fit max-w-[300px] gap-0 rounded-xl border border-border bg-card py-0 shadow-sm">
            <CardContent className="p-0">
              <Calendar
                locale={uz}
                mode="single"
                selected={date}
                onSelect={handleSelect}
                month={currentMonth}
                onMonthChange={setCurrentMonth}
                fixedWeeks
                className="p-3 [--cell-size:--spacing(9.5)]"
              />
            </CardContent>
            <CardFooter className="grid grid-cols-3 gap-2 border-t px-6 pt-4 pb-4">
              {[
                { label: 'Bugun', value: 0 },
                { label: 'Ertaga', value: 1 },
                { label: "3 kun", value: 3 },
                { label: "1 hafta", value: 7 },
                { label: "2 hafta", value: 14 },
              ].map((preset) => (
                <Button
                  key={preset.value}
                  variant="outline"
                  size="sm"
                  className="w-full"
                  type="button"
                  onClick={() => handlePresetClick(preset.value)}
                >
                  {preset.label}
                </Button>
              ))}
            </CardFooter>
          </Card>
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
    <form onSubmit={handleSubmit} className="border-b border-border px-4 py-3 bg-muted/50">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground font-medium">
            Vazifa nomi <span className="text-red-500">*</span>
          </span>
          <Input
            ref={titleInputRef}
            placeholder="Nima qilinishi kerak?"
            value={form.title}
            onChange={(e) => {
              setForm((prev) => ({ ...prev, title: e.target.value }))
              if (errors.title) setErrors(prev => ({ ...prev, title: undefined }))
            }}
            required
            aria-invalid={!!errors.title}
            aria-describedby={errors.title ? 'title-error' : undefined}
            className={errors.title ? 'border-red-500' : ''}
          />
          {errors.title && (
            <span id="title-error" className="text-xs text-red-500" role="alert">
              {errors.title}
            </span>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground font-medium">Tavsif (ixtiyoriy)</span>
          <Input
            placeholder="Batafsil ma'lumot..."
            value={form.description}
            onChange={(e) => {
              setForm((prev) => ({ ...prev, description: e.target.value }))
              if (errors.description) setErrors(prev => ({ ...prev, description: undefined }))
            }}
            aria-invalid={!!errors.description}
            aria-describedby={errors.description ? 'description-error' : undefined}
            className={errors.description ? 'border-red-500' : ''}
          />
          {errors.description && (
            <span id="description-error" className="text-xs text-red-500" role="alert">
              {errors.description}
            </span>
          )}
        </div>
      </div>
      
      <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
        <PresetDatePicker
          label="Muddati"
          required
          value={form.dueDate}
          onChange={(value) => {
            setForm((prev) => ({ ...prev, dueDate: value }))
          }}
          error={errors.dueDate}
          onErrorClear={() => setErrors(prev => ({ ...prev, dueDate: undefined }))}
        />
        <TimePicker
          label="Vaqti"
          value={form.dueTime}
          onChange={(v) => setForm((prev) => ({ ...prev, dueTime: v }))}
          error={errors.dueTime}
          onErrorClear={() => setErrors(prev => ({ ...prev, dueTime: undefined }))}
        />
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
        <PresetDatePicker
          label="Eslatma sanasi"
          value={form.reminderDate}
          onChange={(value) => {
            setForm((prev) => ({ ...prev, reminderDate: value }))
          }}
          error={errors.reminderDate}
          onErrorClear={() => setErrors(prev => ({ ...prev, reminderDate: undefined }))}
        />
        <TimePicker
          label="Eslatma vaqti"
          value={form.reminderTime}
          onChange={(v) => setForm((prev) => ({ ...prev, reminderTime: v }))}
          error={errors.reminderTime}
          onErrorClear={() => setErrors(prev => ({ ...prev, reminderTime: undefined }))}
        />
      </div>

      <div className="flex items-center justify-end gap-2 mt-3">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={saving}>
          Bekor qilish
        </Button>
        <Button 
          size="sm" 
          type="submit" 
          disabled={saving} 
          className="bg-blue-600 hover:bg-blue-700 text-white"
          aria-busy={saving}
        >
          {saving ? 'Saqlanmoqda...' : 'Vazifani saqlash'}
        </Button>
      </div>
    </form>
  )
}
