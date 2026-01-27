/**
 * Online Status Hook
 * 
 * Internet aloqasini kuzatish uchun custom hook
 */

import { useState, useEffect } from 'react'

interface UseOnlineStatusProps {
  onOnline?: () => void
}

interface UseOnlineStatusReturn {
  isOnline: boolean
}

export function useOnlineStatus({ onOnline }: UseOnlineStatusProps = {}): UseOnlineStatusReturn {
  const [isOnline, setIsOnline] = useState(true)

  useEffect(() => {
    // SSR safe check
    if (typeof window === 'undefined') return

    const handleOnline = () => {
      setIsOnline(true)
      onOnline?.()
    }
    
    const handleOffline = () => {
      setIsOnline(false)
    }
    
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [onOnline])

  return {
    isOnline,
  }
}
