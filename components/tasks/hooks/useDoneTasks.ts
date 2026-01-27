/**
 * Done Tasks Hook
 * 
 * Bajarilgan vazifalarni boshqarish uchun custom hook
 */

import { useCallback, useState } from 'react'
import type { Task } from '../types'
import { logger } from '@/lib/utils/logger'
import { fetchWithTimeout } from '@/lib/utils/fetchWithTimeout'
import { DONE_TASKS_LIMIT, NETWORK_TIMEOUT_MS } from '../constants'

interface UseDoneTasksReturn {
  doneTasks: Task[]
  loadingDone: boolean
  loadDoneTasks: () => Promise<void>
}

export function useDoneTasks(tzOffsetMinutes: number): UseDoneTasksReturn {
  const [doneTasks, setDoneTasks] = useState<Task[]>([])
  const [loadingDone, setLoadingDone] = useState(false)

  const loadDoneTasks = useCallback(async () => {
    setLoadingDone(true)
    
    try {
      const res = await fetchWithTimeout(
        `/api/tasks?done=true&limit=${DONE_TASKS_LIMIT}&tzOffsetMinutes=${tzOffsetMinutes}`,
        { timeout: NETWORK_TIMEOUT_MS }
      )
      
      if (!res.ok) {
        const body = await res.json().catch(() => null) as { error?: string } | null
        const msg = body?.error || (res.status === 401 ? 'Iltimos qaytadan kiring' : `Bajarilgan vazifalarni yuklashda xatolik (${res.status})`)
        logger.error('Bajarilgan vazifalarni yuklashda xatolik', new Error(msg), { status: res.status })
        setDoneTasks([])
        return
      }
      
      const data = await res.json() as { tasks?: Task[] }
      setDoneTasks((data.tasks || []) as Task[])
    } catch (err) {
      logger.error('Bajarilgan vazifalarni yuklashda xatolik', err, { tzOffsetMinutes })
      setDoneTasks([])
    } finally {
      setLoadingDone(false)
    }
  }, [tzOffsetMinutes])

  return {
    doneTasks,
    loadingDone,
    loadDoneTasks,
  }
}
