/**
 * Task Form Hook
 * 
 * Vazifa yaratish formasi uchun custom hook
 */

import { useState } from 'react'
import { toast } from 'sonner'
import type { Task } from '../types'
import { logger } from '@/lib/utils/logger'
import { fetchWithTimeout } from '@/lib/utils/fetchWithTimeout'
import { NETWORK_TIMEOUT_MS } from '../constants'

// Simple sanitization function (alternative to DOMPurify for server-side rendering)
function sanitizeInput(input: string): string {
  return input
    .trim()
    .replace(/[<>]/g, '') // Remove < and > to prevent basic XSS
    .slice(0, 1000) // Limit length
}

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

const initialFormState: TaskFormData = {
  title: '',
  description: '',
  type: 'call',
  dueDate: new Date().toISOString().slice(0, 10),
  dueTime: '09:00',
  contact: null,
  deal: null,
  owner: null,
  assignees: [],
  reminderDate: '',
  reminderTime: '',
}

interface UseTaskFormReturn {
  form: TaskFormData
  setForm: React.Dispatch<React.SetStateAction<TaskFormData>>
  saving: boolean
  handleCreate: (e: React.FormEvent, onSuccess: () => void) => Promise<void>
  resetForm: () => void
}

export function useTaskForm(): UseTaskFormReturn {
  const [form, setForm] = useState<TaskFormData>(initialFormState)
  const [saving, setSaving] = useState(false)

  const resetForm = () => {
    setForm(initialFormState)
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

      const res = await fetchWithTimeout('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: form.type,
          title: form.title ? sanitizeInput(form.title) : undefined,
          description: form.description ? sanitizeInput(form.description) : undefined,
          dueAt: dueAt.toISOString(),
          contactId: form.contact?.id,
          dealId: form.deal?.id,
          ownerId: form.owner?.id,
          assigneeIds: form.assignees.map(a => a.id),
          reminderAt,
        }),
        timeout: NETWORK_TIMEOUT_MS
      })

      if (!res.ok) {
        const error = await res.json().catch(() => ({ error: '' }))
        const msg = (error as { error?: string })?.error || 'Vazifa yaratishda xatolik'
        toast.error(msg)
        return
      }
      
      resetForm()
      onSuccess()
    } catch (err) {
      logger.error('Vazifa yaratishda xatolik', err, { form })
      toast.error('Vazifa yaratishda xatolik')
    } finally {
      setSaving(false)
    }
  }

  return {
    form,
    setForm,
    saving,
    handleCreate,
    resetForm,
  }
}
