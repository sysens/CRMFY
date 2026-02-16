/**
 * Task Actions Hook
 * 
 * Vazifa amallarini boshqarish uchun custom hook
 */

import { useCallback } from 'react'
import { toast } from 'sonner'
import type { Task } from '../types'
import { logger } from '@/lib/utils/logger'
import { fetchWithCsrfTimeout } from '@/lib/utils/fetchWithCsrfTimeout'
import { NETWORK_TIMEOUT_MS } from '../constants'

interface UseTaskActionsProps {
  loadColumns: () => Promise<void>
  loadDoneTasks?: () => Promise<void>
  showDone: boolean
}

interface UseTaskActionsReturn {
  handleCompleteToggle: (task: Task, nextDone: boolean) => Promise<void>
  handleDelete: (task: Task) => Promise<void>
  handleUpdate: (task: Task, payload: Partial<Pick<Task, 'type' | 'contact' | 'deal' | 'title' | 'description' | 'owner' | 'assignees' | 'reminderAt'>>) => Promise<void>
}

export function useTaskActions({
  loadColumns,
  loadDoneTasks,
  showDone,
}: UseTaskActionsProps): UseTaskActionsReturn {
  const handleCompleteToggle = useCallback(
    async (task: Task, nextDone: boolean) => {
      try {
        const res = await fetchWithCsrfTimeout(`/api/tasks/${task.id}/complete`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ done: nextDone }),
          timeout: NETWORK_TIMEOUT_MS
        })
        
        if (!res.ok) {
          if (res.status === 401) {
            toast.error('Sessiya tugadi. Iltimos qaytadan kiring.')
          } else if (res.status === 404) {
            toast.error('Vazifa topilmadi.')
          } else {
            toast.error('Vazifani yangilashda xatolik yuz berdi.')
          }
          return
        }
        
        await loadColumns()
        if (showDone && loadDoneTasks) {
          await loadDoneTasks()
        }
      } catch (err) {
        logger.error('Vazifani bajarish holatini o\'zgartirishda xatolik', err, { taskId: task.id, nextDone })
        if (err instanceof TypeError && err.message.includes('fetch')) {
          toast.error('Internet aloqasi yo\'q. Iltimos qaytadan urinib ko\'ring.')
        } else {
          toast.error('Vazifani yangilashda xatolik yuz berdi.')
        }
      }
    },
    [loadColumns, loadDoneTasks, showDone],
  )

  const handleDelete = useCallback(
    async (task: Task) => {
      try {
        const res = await fetchWithCsrfTimeout(`/api/tasks/${task.id}`, {
          method: 'DELETE',
          timeout: NETWORK_TIMEOUT_MS
        })
        
        if (!res.ok) {
          if (res.status === 401) {
            toast.error('Sessiya tugadi. Iltimos qaytadan kiring.')
          } else if (res.status === 404) {
            toast.error('Vazifa topilmadi.')
          } else {
            toast.error('Vazifani o\'chirishda xatolik yuz berdi.')
          }
          return
        }
        
        await loadColumns()
        if (showDone && loadDoneTasks) {
          await loadDoneTasks()
        }
      } catch (err) {
        logger.error('Vazifani o\'chirishda xatolik', err, { taskId: task.id })
        if (err instanceof TypeError && err.message.includes('fetch')) {
          toast.error('Internet aloqasi yo\'q. Iltimos qaytadan urinib ko\'ring.')
        } else {
          toast.error('Vazifani o\'chirishda xatolik yuz berdi.')
        }
      }
    },
    [loadColumns, loadDoneTasks, showDone],
  )

  const handleUpdate = useCallback(
    async (
      task: Task,
      payload: Partial<Pick<Task, 'type' | 'contact' | 'deal' | 'title' | 'description' | 'owner' | 'assignees' | 'reminderAt'>>
    ) => {
      const body: {
        type?: Task['type']
        title?: string | null
        description?: string | null
        contactId?: string | null
        dealId?: string | null
        ownerId?: string | null
        assigneeIds?: string[]
        reminderAt?: string | null
      } = {}

      if (payload.type) body.type = payload.type
      if (payload.title !== undefined) body.title = payload.title
      if (payload.description !== undefined) body.description = payload.description
      if ('contact' in payload) body.contactId = payload.contact ? payload.contact.id : null
      if ('deal' in payload) body.dealId = payload.deal ? payload.deal.id : null
      if ('owner' in payload) body.ownerId = payload.owner ? payload.owner.id : null
      if ('assignees' in payload) body.assigneeIds = payload.assignees ? payload.assignees.map(a => a.id) : []
      if ('reminderAt' in payload) body.reminderAt = payload.reminderAt

      try {
        const res = await fetchWithCsrfTimeout(`/api/tasks/${task.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          timeout: NETWORK_TIMEOUT_MS
        })
        
        if (!res.ok) {
          if (res.status === 401) {
            toast.error('Sessiya tugadi. Iltimos qaytadan kiring.')
          } else if (res.status === 404) {
            toast.error('Vazifa topilmadi.')
          } else {
            const error = await res.json().catch(() => ({ error: '' }))
            const msg = (error as { error?: string })?.error || 'Vazifani yangilashda xatolik yuz berdi.'
            toast.error(msg)
          }
          return
        }
        
        await loadColumns()
        if (showDone && loadDoneTasks) {
          await loadDoneTasks()
        }
      } catch (err) {
        logger.error('Vazifani yangilashda xatolik', err, { taskId: task.id, payload })
        if (err instanceof TypeError && err.message.includes('fetch')) {
          toast.error('Internet aloqasi yo\'q. Iltimos qaytadan urinib ko\'ring.')
        } else {
          toast.error('Vazifani yangilashda xatolik yuz berdi.')
        }
      }
    },
    [loadColumns, loadDoneTasks, showDone],
  )

  return {
    handleCompleteToggle,
    handleDelete,
    handleUpdate,
  }
}
