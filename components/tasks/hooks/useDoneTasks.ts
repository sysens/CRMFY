/**
 * Done Tasks Hook
 *
 * Bajarilgan vazifalarni boshqarish uchun custom hook.
 * Ro'yxat bajarilgan vaqti bo'yicha (eng so'nggisi birinchi) sahifalab yuklanadi.
 */

import { useCallback, useRef, useState } from 'react'
import type { Task } from '../types'
import { logger } from '@/lib/utils/logger'
import { fetchWithTimeout } from '@/lib/utils/fetchWithTimeout'
import { DONE_TASKS_LIMIT, NETWORK_TIMEOUT_MS } from '../constants'

interface UseDoneTasksReturn {
  doneTasks: Task[]
  loadingDone: boolean
  hasMoreDone: boolean
  loadDoneTasks: () => Promise<void>
  loadMoreDoneTasks: () => Promise<void>
}

export function useDoneTasks(tzOffsetMinutes: number): UseDoneTasksReturn {
  const [doneTasks, setDoneTasks] = useState<Task[]>([])
  const [loadingDone, setLoadingDone] = useState(false)
  const [hasMoreDone, setHasMoreDone] = useState(false)
  const requestIdRef = useRef(0)

  const fetchPage = useCallback(async (offset: number) => {
    const res = await fetchWithTimeout(
      `/api/tasks?done=true&limit=${DONE_TASKS_LIMIT}&offset=${offset}&tzOffsetMinutes=${tzOffsetMinutes}`,
      { timeout: NETWORK_TIMEOUT_MS }
    )

    if (!res.ok) {
      const body = await res.json().catch(() => null) as { error?: string } | null
      const msg = body?.error || (res.status === 401 ? 'Iltimos qaytadan kiring' : `Bajarilgan vazifalarni yuklashda xatolik (${res.status})`)
      throw new Error(msg)
    }

    return await res.json() as { tasks?: Task[]; hasMore?: boolean }
  }, [tzOffsetMinutes])

  const loadDoneTasks = useCallback(async () => {
    const requestId = ++requestIdRef.current
    setLoadingDone(true)

    try {
      const data = await fetchPage(0)
      if (requestId !== requestIdRef.current) return
      setDoneTasks(data.tasks || [])
      setHasMoreDone(Boolean(data.hasMore))
    } catch (err) {
      if (requestId !== requestIdRef.current) return
      logger.error('Bajarilgan vazifalarni yuklashda xatolik', err, { tzOffsetMinutes })
      setDoneTasks([])
      setHasMoreDone(false)
    } finally {
      if (requestId === requestIdRef.current) setLoadingDone(false)
    }
  }, [fetchPage, tzOffsetMinutes])

  const loadMoreDoneTasks = useCallback(async () => {
    const requestId = ++requestIdRef.current
    setLoadingDone(true)

    try {
      const data = await fetchPage(doneTasks.length)
      if (requestId !== requestIdRef.current) return
      setDoneTasks((current) => {
        const seen = new Set(current.map((task) => task.id))
        return [...current, ...(data.tasks || []).filter((task) => !seen.has(task.id))]
      })
      setHasMoreDone(Boolean(data.hasMore))
    } catch (err) {
      if (requestId !== requestIdRef.current) return
      logger.error("Bajarilgan vazifalarni qo'shimcha yuklashda xatolik", err, { offset: doneTasks.length })
    } finally {
      if (requestId === requestIdRef.current) setLoadingDone(false)
    }
  }, [doneTasks.length, fetchPage])

  return {
    doneTasks,
    loadingDone,
    hasMoreDone,
    loadDoneTasks,
    loadMoreDoneTasks,
  }
}
