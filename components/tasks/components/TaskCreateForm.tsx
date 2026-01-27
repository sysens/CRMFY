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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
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
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground font-medium">
            Muddati <span className="text-red-500">*</span>
          </span>
          <Input
            type="date"
            value={form.dueDate}
            onChange={(e) => {
              setForm((prev) => ({ ...prev, dueDate: e.target.value }))
              if (errors.dueDate) setErrors(prev => ({ ...prev, dueDate: undefined }))
            }}
            required
            aria-invalid={!!errors.dueDate}
            className={errors.dueDate ? 'border-red-500' : ''}
          />
          {errors.dueDate && (
            <span className="text-xs text-red-500" role="alert">{errors.dueDate}</span>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground font-medium">Vaqti</span>
          <Input
            type="time"
            value={form.dueTime}
            onChange={(e) => {
              setForm((prev) => ({ ...prev, dueTime: e.target.value }))
              if (errors.dueTime) setErrors(prev => ({ ...prev, dueTime: undefined }))
            }}
            aria-invalid={!!errors.dueTime}
            className={errors.dueTime ? 'border-red-500' : ''}
          />
          {errors.dueTime && (
            <span className="text-xs text-red-500" role="alert">{errors.dueTime}</span>
          )}
        </div>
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
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground font-medium">Eslatma sanasi</span>
          <Input
            type="date"
            value={form.reminderDate}
            onChange={(e) => {
              setForm((prev) => ({ ...prev, reminderDate: e.target.value }))
              if (errors.reminderDate) setErrors(prev => ({ ...prev, reminderDate: undefined }))
            }}
            aria-invalid={!!errors.reminderDate}
            className={errors.reminderDate ? 'border-red-500' : ''}
          />
          {errors.reminderDate && (
            <span className="text-xs text-red-500" role="alert">{errors.reminderDate}</span>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground font-medium">Eslatma vaqti</span>
          <Input
            type="time"
            value={form.reminderTime}
            onChange={(e) => {
              setForm((prev) => ({ ...prev, reminderTime: e.target.value }))
              if (errors.reminderTime) setErrors(prev => ({ ...prev, reminderTime: undefined }))
            }}
            aria-invalid={!!errors.reminderTime}
            className={errors.reminderTime ? 'border-red-500' : ''}
          />
          {errors.reminderTime && (
            <span className="text-xs text-red-500" role="alert">{errors.reminderTime}</span>
          )}
        </div>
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
