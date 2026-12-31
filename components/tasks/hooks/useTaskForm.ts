/**
 * Task Form Hook
 * 
 * Vazifa yaratish formasi uchun custom hook
 */

import { useState } from 'react'
import { format } from 'date-fns'
import { toast } from 'sonner'
import type { Task } from '../types'
import { logger } from '@/lib/utils/logger'
import { api, ApiError } from '@/lib/client/api'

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

const createInitialFormState = (): TaskFormData => ({
  title: '',
  description: '',
  type: 'call',
  dueDate: format(new Date(), 'yyyy-MM-dd'),
  // Kun oxiri: bugungi vazifa saqlangan zahoti "Kechikkan" bo'lib qolmasin (lid oynasida ham shunday)
  dueTime: '23:59',
  contact: null,
  deal: null,
  owner: null,
  assignees: [],
  reminderDate: '',
  reminderTime: '',
})

interface UseTaskFormReturn {
  form: TaskFormData
  setForm: React.Dispatch<React.SetStateAction<TaskFormData>>
  /** Forma to'ldirila boshlangan: tasodifan yopilsa yozilganlar yo'qoladi */
  isDirty: boolean
  saving: boolean
  handleCreate: (e: React.FormEvent, onSuccess: () => void) => Promise<void>
  resetForm: () => void
}

export function useTaskForm(): UseTaskFormReturn {
  const [form, setForm] = useState<TaskFormData>(createInitialFormState)
  const [saving, setSaving] = useState(false)

  const resetForm = () => {
    setForm(createInitialFormState())
  }

  const handleCreate = async (e: React.FormEvent, onSuccess: () => void) => {
    e.preventDefault()
    
    const dueAt = new Date(`${form.dueDate}T${form.dueTime || '09:00'}`)
    if (Number.isNaN(dueAt.getTime())) {
      toast.error('Noto\'g\'ri sana/vaqt')
      return
    }

    setSaving(true)
    
    try {
      let reminderAt: string | undefined
      if (form.reminderDate && form.reminderTime) {
        reminderAt = new Date(`${form.reminderDate}T${form.reminderTime}`).toISOString()
      }

      const payload = {
        type: form.type,
        title: form.title.trim() || undefined,
        description: form.description.trim() || undefined,
        dueAt: dueAt.toISOString(),
        contactId: form.contact?.id,
        dealId: form.deal?.id,
        ownerId: form.owner?.id,
        assigneeIds: form.assignees.map(a => a.id),
        reminderAt,
      }
      await api.tasks.create(payload as Parameters<typeof api.tasks.create>[0])

      toast.success('Vazifa yaratildi')
      resetForm()
      onSuccess()
    } catch (err) {
      logger.error('Vazifa yaratishda xatolik', err, { form })
      toast.error(err instanceof ApiError ? err.message : 'Vazifa yaratishda xatolik')
    } finally {
      setSaving(false)
    }
  }

  return {
    form,
    setForm,
    isDirty: JSON.stringify(form) !== JSON.stringify(createInitialFormState()),
    saving,
    handleCreate,
    resetForm,
  }
}
