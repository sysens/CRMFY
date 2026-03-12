/**
 * Session Check Hook
 * 
 * Mavjud sessiyani tekshirish uchun custom hook
 */

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { sanitizeReturnUrl } from '../utils/return-url'
import { 
  SESSION_CHECK_TIMEOUT_MS, 
  SESSION_CHECK_RETRIES,
  SESSION_CHECK_RETRY_DELAY_MS 
} from '../constants'

interface SessionResponse {
  authenticated?: boolean
}

interface UseSessionCheckProps {
  returnUrl: string
}

interface UseSessionCheckReturn {
  checkingSession: boolean
}

export function useSessionCheck({ returnUrl }: UseSessionCheckProps): UseSessionCheckReturn {
  const router = useRouter()
  const [checkingSession, setCheckingSession] = useState(true)
  const safeReturnUrl = sanitizeReturnUrl(returnUrl)

  useEffect(() => {
    let isMounted = true
    
    const checkExistingSession = async (retries = SESSION_CHECK_RETRIES): Promise<void> => {
      if (!isMounted) return
      
      try {
        const controller = new AbortController()
        const timeoutId = setTimeout(() => controller.abort(), SESSION_CHECK_TIMEOUT_MS)

        const res = await fetch('/api/auth/session', {
          signal: controller.signal
        })
        
        clearTimeout(timeoutId)

        if (!isMounted) return

        if (res.ok) {
          const data: SessionResponse = await res.json()
          if (data.authenticated && isMounted) {
            router.push(safeReturnUrl)
            return
          }
        }
      } catch (error) {
        // Retry on network error
        if (isMounted && retries > 0 && error instanceof Error && error.name !== 'AbortError') {
          await new Promise(resolve => setTimeout(resolve, SESSION_CHECK_RETRY_DELAY_MS))
          return checkExistingSession(retries - 1)
        }
        // Silently fail - user can still login
      } finally {
        if (isMounted) {
          setCheckingSession(false)
        }
      }
    }
    
    checkExistingSession()
    
    return () => {
      isMounted = false
    }
  }, [router, safeReturnUrl])

  return {
    checkingSession,
  }
}
