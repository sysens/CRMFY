/**
 * Task Actions Hook
 * 
 * Vazifa amallarini boshqarish uchun custom hook
 */

import { useCallback } from 'react'
import { toast } from 'sonner'
import type { Task, TaskUpdatePayload } from '../types'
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
  /** O'chirilsa true qaytaradi */
  handleDelete: (task: Task) => Promise<boolean>
  /** Faqat o'zgargan maydonlarni yuboradi; muvaffaqiyatli bo'lsa true qaytaradi */
  handleUpdate: (task: Task, payload: TaskUpdatePayload) => Promise<boolean>
}

/** Server aytgan sabab (masalan, huquq yo'qligi), u bo'lmasa umumiy matn */
async function readServerError(res: Response, fallback: string): Promise<string> {
  const body = (await res.json().catch(() => null)) as { error?: string } | null
  return body?.error || fallback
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
            toast.error(await readServerError(res, 'Vazifani yangilashda xatolik yuz berdi.'))
          }
          return
        }
        
        await loadColumns()
        if (showDone && loadDoneTasks) {
          await loadDoneTasks()
        }
      } catch (err) {
        logger.error('Vazifani bajarish holatini o\'zgartirishda xatolik', err, { taskId: task.id, nextDone })
        if (err instanceof TypeError) {
          toast.error('Internet aloqasi yo\'q. Iltimos qaytadan urinib ko\'ring.')
        } else {
          toast.error('Vazifani yangilashda xatolik yuz berdi.')
        }
      }
    },
    [loadColumns, loadDoneTasks, showDone],
  )

  const handleDelete = useCallback(
    async (task: Task): Promise<boolean> => {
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
            toast.error(await readServerError(res, 'Vazifani o\'chirishda xatolik yuz berdi.'))
          }
          return false
        }

        await loadColumns()
        if (showDone && loadDoneTasks) {
          await loadDoneTasks()
        }
        return true
      } catch (err) {
        logger.error('Vazifani o\'chirishda xatolik', err, { taskId: task.id })
        if (err instanceof TypeError) {
          toast.error('Internet aloqasi yo\'q. Iltimos qaytadan urinib ko\'ring.')
        } else {
          toast.error('Vazifani o\'chirishda xatolik yuz berdi.')
        }
        return false
      }
    },
    [loadColumns, loadDoneTasks, showDone],
  )

  const handleUpdate = useCallback(
    async (task: Task, payload: TaskUpdatePayload): Promise<boolean> => {
      // Faqat aniq berilgan (undefined bo'lmagan) maydonlar yuboriladi — server
      // yuborilmagan maydonlarni (masalan, ijrochilar, eslatma) o'zgartirmaydi.
      const body: TaskUpdatePayload = {}
      for (const [key, value] of Object.entries(payload) as [keyof TaskUpdatePayload, TaskUpdatePayload[keyof TaskUpdatePayload]][]) {
        if (value !== undefined) {
          ;(body as Record<string, unknown>)[key] = value
        }
      }

      if (Object.keys(body).length === 0) {
        return true
      }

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
            toast.error(await readServerError(res, 'Vazifani yangilashda xatolik yuz berdi.'))
          }
          return false
        }
        
        await loadColumns()
        if (showDone && loadDoneTasks) {
          await loadDoneTasks()
        }
        return true
      } catch (err) {
        logger.error('Vazifani yangilashda xatolik', err, { taskId: task.id, fields: Object.keys(body) })
        if (err instanceof TypeError) {
          toast.error("Internet aloqasi yo'q. Iltimos qaytadan urinib ko'ring.")
        } else {
          toast.error('Vazifani yangilashda xatolik yuz berdi.')
        }
        return false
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
