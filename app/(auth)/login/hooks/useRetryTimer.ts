/**
 * Retry Timer Hook
 * 
 * Qayta urinish taymerini boshqarish uchun custom hook
 */

import { useCallback, useEffect, useState } from 'react'

interface UseRetryTimerReturn {
  retryAfter: number
  setRetryAfter: (seconds: number) => void
}

export function useRetryTimer(): UseRetryTimerReturn {
  // Hisoblagich emas, tugash vaqti saqlanadi: fon tabida brauzer taymerni sekinlatsa ham qolgan vaqt to'g'ri chiqadi.
  const [deadline, setDeadline] = useState(0)
  const [now, setNow] = useState(0)
  const retryAfter = Math.max(0, Math.ceil((deadline - now) / 1000))
  const isWaiting = retryAfter > 0

  const setRetryAfter = useCallback((seconds: number) => {
    const current = Date.now()
    setNow(current)
    setDeadline(current + seconds * 1000)
  }, [])

  useEffect(() => {
    if (!isWaiting) return

    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [isWaiting])

  return {
    retryAfter,
    setRetryAfter,
  }
}
