/**
 * Login Submit Hook
 * 
 * Login forma submit qilish uchun custom hook
 */

import { useState, useCallback, useRef, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { z } from 'zod'
import * as Sentry from '@sentry/nextjs'
import { broadcastLogin } from '@/lib/client/storage-sync'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import type { LoginFormData, LoginFormErrors } from '../types'
import { sanitizeReturnUrl } from '../utils/return-url'
import { 
  REQUEST_TIMEOUT_MS,
  MIN_LOADING_DURATION_MS,
  SUCCESS_REDIRECT_DELAY_MS,
  DEFAULT_RETRY_AFTER_SECONDS,
  DEFAULT_RETURN_URL
} from '../constants'

const loginSchema = z.object({
  email: z.string().email("Email noto'g'ri kiritildi"),
  password: z.string().min(1, "Parol kiritilishi shart"),
  rememberMe: z.boolean().optional(),
})

interface UseLoginSubmitProps {
  csrfToken: string
  csrfError: boolean
  isOnline: boolean
  localBlocked: boolean
  retryAfter: number
  returnUrl: string
  onAddAttempt: () => void
  onClearAttempts: () => void
  onSetRetryAfter: (seconds: number) => void
}

interface UseLoginSubmitReturn {
  loading: boolean
  success: boolean
  error: string | null
  fieldErrors: LoginFormErrors
  handleSubmit: (e: React.FormEvent, formData: LoginFormData) => Promise<void>
  dismissError: () => void
  copyErrorToClipboard: () => Promise<void>
}

interface LoginApiErrorResponse {
  error?: string
  retryAfter?: number
}

function shouldCountFailedAttempt(status: number, errorMessage: string): boolean {
  const normalized = errorMessage.toLowerCase()
  return (
    status === 401 ||
    normalized.includes("invalid credentials") ||
    normalized.includes("email yoki parol") ||
    normalized.includes("noto'g'ri")
  )
}

export function useLoginSubmit({
  csrfToken,
  csrfError,
  isOnline,
  localBlocked,
  retryAfter,
  returnUrl,
  onAddAttempt,
  onClearAttempts,
  onSetRetryAfter,
}: UseLoginSubmitProps): UseLoginSubmitReturn {
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [success, setSuccess] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<LoginFormErrors>({})
  
  const submitAttempted = useRef<boolean>(false)
  const abortControllerRef = useRef<AbortController | undefined>(undefined)
  const errorDismissTimer = useRef<NodeJS.Timeout | undefined>(undefined)

  const dismissError = useCallback(() => {
    setError(null)
    if (errorDismissTimer.current) {
      clearTimeout(errorDismissTimer.current)
    }
  }, [])

  const copyErrorToClipboard = useCallback(async () => {
    if (error) {
      try {
        await navigator.clipboard.writeText(error)
      } catch {
        // Silently fail
      }
    }
  }, [error])

  // Auto-dismiss errors after timeout (15 seconds for accessibility)
  useEffect(() => {
    if (error) {
      errorDismissTimer.current = setTimeout(() => {
        setError(null)
      }, 15000)
    }

    return () => {
      if (errorDismissTimer.current) {
        clearTimeout(errorDismissTimer.current)
      }
    }
  }, [error])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort()
      }
    }
  }, [])

  const handleSubmit = useCallback(async (e: React.FormEvent, formData: LoginFormData) => {
    e.preventDefault()
    
    // Prevent double submission with ref tracking
    if (loading) return
    
    if (submitAttempted.current) {
      submitAttempted.current = false
    }
    
    // Check CSRF token
    if (!csrfToken || csrfError) {
      setError('Xavfsizlik tokeni mavjud emas. Sahifani yangilang.')
      return
    }

    // Check online status
    if (!isOnline) {
      setError("Internet aloqasi yo'q. Iltimos, tarmoqni tekshiring.")
      return
    }

    // Check local blocking
    if (localBlocked) {
      setError(`Juda ko'p urinish. ${retryAfter} soniya kuting.`)
      return
    }

    // Check retry timer
    if (retryAfter > 0) {
      setError(`Qaytadan urinish uchun ${retryAfter} soniya kuting.`)
      return
    }

    setLoading(true)
    setError(null)
    setFieldErrors({})
    
    // Track loading start time for minimum duration
    const startTime = Date.now()

    // Validate form
    const result = loginSchema.safeParse(formData)
    if (!result.success) {
      const errors: LoginFormErrors = {}
      let firstErrorField: string | null = null
      
      result.error.issues.forEach((issue) => {
        if (issue.path[0]) {
          const fieldName = issue.path[0].toString() as keyof LoginFormErrors
          errors[fieldName] = issue.message
          if (!firstErrorField) {
            firstErrorField = fieldName
          }
        }
      })
      setFieldErrors(errors)
      setLoading(false)
      submitAttempted.current = true
      
      // Focus first error field for accessibility
      if (firstErrorField) {
        setTimeout(() => {
          const element = document.getElementById(firstErrorField as string)
          element?.focus()
        }, 100)
      }
      
      Sentry.captureMessage('Login validation failed', {
        level: 'info',
        tags: { component: 'LoginPage' },
        extra: { errors }
      })
      return
    }

    // Abort previous request if exists
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
      abortControllerRef.current = undefined
    }

    // Request timeout with cancellation
    const requestController = new AbortController()
    abortControllerRef.current = requestController
    let timedOut = false
    const timeoutId = setTimeout(() => {
      timedOut = true
      requestController.abort()
    }, REQUEST_TIMEOUT_MS)

    try {
      Sentry.addBreadcrumb({
        category: 'auth',
        message: 'Login attempt',
        level: 'info'
      })

      const response = await fetchWithCsrf('/api/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-csrf-token': csrfToken,
        },
        signal: requestController.signal,
        body: JSON.stringify({
          ...formData,
          email: formData.email.trim().toLowerCase(),
        }),
      })

      clearTimeout(timeoutId)
      abortControllerRef.current = undefined

      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as LoginApiErrorResponse
        const errorMessage = payload.error || "Tizimga kirishda xatolik yuz berdi."

        if (shouldCountFailedAttempt(response.status, errorMessage)) {
          onAddAttempt()
        }
        
        // Network error differentiation
        if (errorMessage.includes('Database') || errorMessage.includes('connection')) {
          setError('Server bilan aloqa yo\'q. Keyinroq urinib ko\'ring.')
        } else if (errorMessage.includes('timeout')) {
          setError('So\'rov vaqti tugadi. Internetingizni tekshiring.')
        } else {
          setError(errorMessage)
        }
        
        // Handle rate limiting
        const retryAfterHeader = response.headers.get('Retry-After')
        const retryAfterFromHeader = retryAfterHeader ? Number(retryAfterHeader) : NaN
        if (typeof payload.retryAfter === 'number' && payload.retryAfter > 0) {
          onSetRetryAfter(payload.retryAfter)
        } else if (Number.isFinite(retryAfterFromHeader) && retryAfterFromHeader > 0) {
          onSetRetryAfter(retryAfterFromHeader)
        } else if (response.status === 429 || errorMessage.toLowerCase().includes('many')) {
          onSetRetryAfter(DEFAULT_RETRY_AFTER_SECONDS)
        }
        
        Sentry.captureMessage('Login failed', {
          level: 'warning',
          tags: { component: 'LoginPage' },
          extra: { error: errorMessage, status: response.status }
        })
        return
      }

      // Success
      onClearAttempts()
      setSuccess(true)
      setFieldErrors({})
      
      // Broadcast login to other tabs
      broadcastLogin()
      
      Sentry.addBreadcrumb({
        category: 'auth',
        message: 'Login successful',
        level: 'info'
      })

      // Ensure minimum loading duration for UX
      const elapsed = Date.now() - startTime
      if (elapsed < MIN_LOADING_DURATION_MS) {
        await new Promise(resolve => 
          setTimeout(resolve, MIN_LOADING_DURATION_MS - elapsed)
        )
      }

      await new Promise(resolve => setTimeout(resolve, SUCCESS_REDIRECT_DELAY_MS))
      
      // Redirect with return URL support va brauzer-level fallback
      try {
        const safeReturnUrl = sanitizeReturnUrl(returnUrl || DEFAULT_RETURN_URL)

        if (typeof window !== 'undefined') {
          window.location.replace(safeReturnUrl)
        } else {
          router.replace(safeReturnUrl)
          router.refresh()
        }
      } catch (routerError) {
        setError("Yo'naltirish xatosi. Sahifani yangilang.")
        Sentry.captureException(routerError, {
          tags: { component: 'LoginPage', action: 'router-redirect' }
        })
      } finally {
        submitAttempted.current = true
      }
    } catch (error) {
      clearTimeout(timeoutId)
      
      // Better error differentiation
      if (error instanceof Error) {
        if (error.name === 'AbortError') {
          if (timedOut) {
            setError("So'rov vaqti tugadi. Iltimos, qaytadan urinib ko'ring.")
          }
          return
        } else if (error.message.includes('fetch')) {
          setError("Tarmoq xatosi. Internetingizni tekshiring.")
        } else {
          setError("Tizimga kirishda xatolik yuz berdi. Iltimos, qaytadan urinib ko'ring.")
        }
      }
      
      Sentry.captureException(error, {
        tags: { component: 'LoginPage' },
        extra: { formData: { email: formData.email } }
      })
    } finally {
      clearTimeout(timeoutId)
      if (abortControllerRef.current === requestController) {
        abortControllerRef.current = undefined
      }
      setLoading(false)
      submitAttempted.current = true
    }
  }, [
    csrfToken, 
    csrfError, 
    isOnline, 
    retryAfter, 
    router, 
    returnUrl,
    loading, 
    localBlocked,
    onAddAttempt,
    onClearAttempts,
    onSetRetryAfter
    // Note: submitAttempted is a ref, not needed in deps
  ])

  return {
    loading,
    success,
    error,
    fieldErrors,
    handleSubmit,
    dismissError,
    copyErrorToClipboard,
  }
}
