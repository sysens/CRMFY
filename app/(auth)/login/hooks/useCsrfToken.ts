/**
 * CSRF Token Hook
 * 
 * CSRF token boshqaruvi uchun custom hook
 */

import { useState, useEffect, useCallback, useRef } from 'react'
import { fetchCsrfTokenWithRetry } from '@/lib/client/csrf-manager'
import { 
  CSRF_TOKEN_EXPIRY_MS, 
  CSRF_PROACTIVE_REFRESH_MS,
  CSRF_CHECK_INTERVAL_MS 
} from '../constants'

interface UseCsrfTokenReturn {
  csrfToken: string
  csrfError: boolean
  csrfLoading: boolean
  fetchCsrfToken: () => Promise<void>
}

const MAX_CSRF_RETRIES = 3
const CSRF_RETRY_DELAY_MS = 5000

export function useCsrfToken(): UseCsrfTokenReturn {
  const [csrfToken, setCsrfToken] = useState('')
  const [csrfTokenFetchTime, setCsrfTokenFetchTime] = useState(0)
  const [csrfError, setCsrfError] = useState(false)
  const [csrfLoading, setCsrfLoading] = useState(true)
  const retryCountRef = useRef(0)

  const loadCsrfToken = useCallback(async function load() {
    const result = await fetchCsrfTokenWithRetry()
    
    if (result.token) {
      setCsrfToken(result.token)
      setCsrfTokenFetchTime(Date.now())
      setCsrfError(false)
      setCsrfLoading(false)
      retryCountRef.current = 0 // Reset retry count on success
    } else {
      setCsrfError(true)
      setCsrfLoading(false)
      // Retry with exponential backoff, max 3 times
      if (retryCountRef.current < MAX_CSRF_RETRIES) {
        retryCountRef.current++
        const delay = CSRF_RETRY_DELAY_MS * retryCountRef.current
        setTimeout(() => {
          setCsrfLoading(true)
          void load()
        }, delay)
      }
    }
  }, [])

  const fetchCsrfToken = useCallback(async () => {
    setCsrfLoading(true)
    await loadCsrfToken()
  }, [loadCsrfToken])

  // Initial fetch (csrfLoading boshidan true)
  useEffect(() => {
    void loadCsrfToken()
  }, [loadCsrfToken])

  // Proactive refresh before expiry
  useEffect(() => {
    if (!csrfToken || !csrfTokenFetchTime) return

    const checkExpiry = () => {
      const elapsed = Date.now() - csrfTokenFetchTime
      const remaining = CSRF_TOKEN_EXPIRY_MS - elapsed
      
      if (remaining < CSRF_PROACTIVE_REFRESH_MS) {
        fetchCsrfToken()
      }
    }

    const interval = setInterval(checkExpiry, CSRF_CHECK_INTERVAL_MS)
    return () => clearInterval(interval)
  }, [csrfToken, csrfTokenFetchTime, fetchCsrfToken])

  return {
    csrfToken,
    csrfError,
    csrfLoading,
    fetchCsrfToken,
  }
}
