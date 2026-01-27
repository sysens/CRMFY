/**
 * Retry Timer Hook
 * 
 * Qayta urinish taymerini boshqarish uchun custom hook
 */

import { useState, useEffect } from 'react'

interface UseRetryTimerReturn {
  retryAfter: number
  setRetryAfter: (seconds: number) => void
}

export function useRetryTimer(): UseRetryTimerReturn {
  const [retryAfter, setRetryAfter] = useState(0)

  useEffect(() => {
    if (retryAfter <= 0 || typeof document === 'undefined') return
    
    let isPaused = false
    
    const handleVisibilityChange = () => {
      isPaused = document.hidden
    }
    
    document.addEventListener('visibilitychange', handleVisibilityChange)
    
    const timer = setInterval(() => {
      if (!isPaused) {
        setRetryAfter(prev => Math.max(0, prev - 1))
      }
    }, 1000)
    
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [retryAfter])

  return {
    retryAfter,
    setRetryAfter,
  }
}
