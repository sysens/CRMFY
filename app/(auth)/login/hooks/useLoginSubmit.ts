/**
 * Login Submit Hook
 * 
 * Login forma submit qilish uchun custom hook
 */

import { useState, useCallback, useRef, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { loginAction } from '@/lib/actions/auth'
import { z } from 'zod'
import * as Sentry from '@sentry/nextjs'
import { broadcastLogin } from '@/lib/client/storage-sync'
import type { LoginFormData, LoginFormErrors } from '../types'
import { 
  REQUEST_TIMEOUT_MS,
  MIN_LOADING_DURATION_MS,
  SUCCESS_REDIRECT_DELAY_MS,
  DEFAULT_RETRY_AFTER_SECONDS,
  DEFAULT_RETURN_URL,
  ADMIN_RETURN_URL,
  ERROR_AUTO_DISMISS_TIME_MS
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
      } catch (err) {
        // Silently fail
      }
    }
  }, [error])

  // Auto-dismiss errors after timeout (15 seconds for accessibility)
  useEffect(() => {
    if (error) {
      errorDismissTimer.current = setTimeout(() => {
        setError(null)
      }, 15000) // 15 seconds for screen readers (not using constant to avoid import)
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
    abortControllerRef.current = new AbortController()
    const timeoutId = setTimeout(() => {
      abortControllerRef.current?.abort()
      setError("So'rov vaqti tugadi. Iltimos, qaytadan urinib ko'ring.")
      setLoading(false)
    }, REQUEST_TIMEOUT_MS)

    try {
      Sentry.addBreadcrumb({
        category: 'auth',
        message: 'Login attempt',
        level: 'info'
      })

      const res = await loginAction({ 
        ...formData, 
        email: formData.email.trim().toLowerCase(),
        csrfToken 
      })

      clearTimeout(timeoutId)

      if (res?.error) {
        // Add to local attempts
        onAddAttempt()
        
        // Network error differentiation
        if (res.error.includes('Database') || res.error.includes('connection')) {
          setError('Server bilan aloqa yo\'q. Keyinroq urinib ko\'ring.')
        } else if (res.error.includes('timeout')) {
          setError('So\'rov vaqti tugadi. Internetingizni tekshiring.')
        } else {
          setError(res.error)
        }
        
        // Handle rate limiting
        if (res.retryAfter) {
          onSetRetryAfter(res.retryAfter)
        } else if (res.error.includes('many')) {
          onSetRetryAfter(DEFAULT_RETRY_AFTER_SECONDS)
        }
        
        Sentry.captureMessage('Login failed', {
          level: 'warning',
          tags: { component: 'LoginPage' },
          extra: { error: res.error }
        })
        return
      }

      if (res?.success) {
        // Clear local attempts on success
        onClearAttempts()
        setSuccess(true)
        setFieldErrors({}) // Reset field errors on success
        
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
          // Always redirect to dashboard first for better UX
          // Admin can navigate to /administrator from there
          const safeReturnUrl = (() => {
            if (returnUrl.startsWith('/') && !returnUrl.startsWith('//')) {
              if (!returnUrl.includes('://')) {
                return returnUrl
              }
            }
            return DEFAULT_RETURN_URL
          })()

          // Ba'zi environmentlarda client-side router.push ishlamay qolsa ham,
          // foydalanuvchini aniq ko'chirish uchun hard redirect qo'llaymiz
          if (typeof window !== 'undefined') {
            window.location.href = safeReturnUrl
          } else {
            router.push(safeReturnUrl)
            router.refresh()
          }
        } catch (routerError) {
          // Fallback if router fails
          setError("Yo'naltirish xatosi. Sahifani yangilang.")
          Sentry.captureException(routerError, {
            tags: { component: 'LoginPage', action: 'router-redirect' }
          })
        } finally {
          submitAttempted.current = true
        }
      }
    } catch (error) {
      clearTimeout(timeoutId)
      
      // Better error differentiation
      if (error instanceof Error) {
        if (error.name === 'AbortError') {
          setError("So'rov bekor qilindi.")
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
