/** Internet aloqasini kuzatadi */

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
    const handleOnline = () => {
      setIsOnline(true)
      onOnline?.()
    }

    const handleOffline = async () => {
      // Shu kompyuterda yoki ichki tarmoqda ishlayotgan sayt internetsiz ham javob beradi
      const reachable = await fetch('/favicon.ico', { method: 'HEAD', cache: 'no-store' }).then(() => true, () => false)
      if (!reachable && !navigator.onLine) setIsOnline(false)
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
