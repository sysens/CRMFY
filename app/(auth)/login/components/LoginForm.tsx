/**
 * Login Form Component
 * 
 * Asosiy login forma komponenti
 */

'use client'

import { useCallback, useEffect, useRef } from 'react'
import Link from 'next/link'
import { detectCapsLock } from '@/lib/client/validation'
import { clearSessionNotification, showSessionNotification } from '@/lib/client/session-notifications'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"

// Hooks
import { useCsrfToken } from '../hooks/useCsrfToken'
import { useSessionCheck } from '../hooks/useSessionCheck'
import { useOnlineStatus } from '../hooks/useOnlineStatus'
import { useRetryTimer } from '../hooks/useRetryTimer'
import { useLocalBruteForce } from '../hooks/useLocalBruteForce'
import { useLoginForm } from '../hooks/useLoginForm'
import { useEmailValidation } from '../hooks/useEmailValidation'
import { usePasswordStrength } from '../hooks/usePasswordStrength'
import { useLoginSubmit } from '../hooks/useLoginSubmit'
import { useMultiTabSync } from '../hooks/useMultiTabSync'

// Components
import { LoginAlerts } from './LoginAlerts'
import { EmailField } from './EmailField'
import { PasswordField } from './PasswordField'
import { LoginFormFooter } from './LoginFormFooter'
import { LoginSubmitButton } from './LoginSubmitButton'

// Constants
import { DEFAULT_RETURN_URL } from '../constants'
import { sanitizeReturnUrl } from '../utils/return-url'

interface LoginFormProps {
  initialReturnUrl?: string
  resetStatus?: string
  emailVerification?: 'success' | 'error'
  sessionExpired?: boolean
}

export function LoginForm({ initialReturnUrl, resetStatus, emailVerification, sessionExpired }: LoginFormProps) {
  const returnUrl = sanitizeReturnUrl(initialReturnUrl ?? DEFAULT_RETURN_URL)
  const submitAttempted = useRef<boolean>(false)
  const resetToastShown = useRef(false)
  const lastErrorToast = useRef<string | null>(null)
  const lastErrorNotificationKey = useRef<string | null>(null)

  // CSRF Token
  const { csrfToken, csrfError, csrfLoading, fetchCsrfToken } = useCsrfToken()

  // Session Check
  const { checkingSession } = useSessionCheck({ returnUrl })

  // Online Status
  const { isOnline } = useOnlineStatus({ 
    onOnline: () => {
      if (csrfError) fetchCsrfToken()
    }
  })

  // Retry Timer
  const { retryAfter, setRetryAfter } = useRetryTimer()

  // Local Brute Force Protection
  const { addAttempt, clearAttempts, localBlocked, remainingTime } = useLocalBruteForce()

  // Form State
  const { 
    formData, 
    setFormData, 
    showPassword, 
    setShowPassword,
    capsLockOn,
    setCapsLockOn 
  } = useLoginForm()

  // Email Validation
  const { 
    emailTouched, 
    setEmailTouched, 
    emailValidation 
  } = useEmailValidation({ email: formData.email })

  // Password Strength
  const { 
    passwordStrength, 
    showPasswordStrength 
  } = usePasswordStrength({ password: formData.password })

  // Login Submit
  const {
    loading,
    success,
    error,
    fieldErrors,
    handleSubmit,
    dismissError,
    copyErrorToClipboard,
  } = useLoginSubmit({
    csrfToken,
    csrfError,
    isOnline,
    localBlocked,
    retryAfter: localBlocked ? remainingTime : retryAfter,
    returnUrl,
    onAddAttempt: addAttempt,
    onClearAttempts: clearAttempts,
    onSetRetryAfter: setRetryAfter,
  })

  // Multi-Tab Sync
  useMultiTabSync({ returnUrl })

  // Storage quota exceeded event - handled via toast notification
  useEffect(() => {
    if (typeof window === 'undefined') return

    const handleQuotaExceeded = () => {
      const notificationKey = 'login:quota-exceeded'
      clearSessionNotification(notificationKey)
      showSessionNotification({
        key: notificationKey,
        title: "Xotira to'lib ketdi",
        description: "Brauzer ma'lumotlarini tozalang.",
        type: 'error',
      })
    }
    
    window.addEventListener('storage-quota-exceeded', handleQuotaExceeded)
    return () => window.removeEventListener('storage-quota-exceeded', handleQuotaExceeded)
  }, [])

  useEffect(() => {
    if (resetToastShown.current) return
    if (resetStatus !== 'success') return

    resetToastShown.current = true
    // Eski parol bilan qilingan urinishlar yangi parol bilan kirishni bloklamasin.
    clearAttempts()
    showSessionNotification({
      key: 'login:reset-success',
      title: 'Parol yangilandi',
      description: 'Endi yangi parol bilan kiring.',
      type: 'success',
    })
  }, [resetStatus, clearAttempts])

  useEffect(() => {
    if (!emailVerification) return

    const notificationKey = `login:email-verification:${emailVerification}`
    clearSessionNotification(notificationKey)
    showSessionNotification(
      emailVerification === 'success'
        ? {
            key: notificationKey,
            title: 'Email tasdiqlandi',
            description: 'Endi yangi email bilan kirasiz.',
            type: 'success',
          }
        : {
            key: notificationKey,
            title: 'Email tasdiqlanmadi',
            description: "Havola yaroqsiz yoki muddati o'tgan. Sozlamalardan emailni qayta o'zgartiring.",
            type: 'error',
          }
    )
  }, [emailVerification])

  useEffect(() => {
    if (!sessionExpired) return

    const notificationKey = 'login:session-expired'
    clearSessionNotification(notificationKey)
    showSessionNotification({
      key: notificationKey,
      title: 'Sessiya muddati tugadi',
      description: 'Davom etish uchun qayta kiring.',
      type: 'warning',
    })
  }, [sessionExpired])

  useEffect(() => {
    if (!error) {
      if (lastErrorNotificationKey.current) {
        clearSessionNotification(lastErrorNotificationKey.current)
        lastErrorNotificationKey.current = null
      }
      lastErrorToast.current = null
      return
    }

    if (lastErrorToast.current === error) {
      return
    }

    lastErrorToast.current = error
    const notificationKey = `login:error:${error}`
    if (lastErrorNotificationKey.current && lastErrorNotificationKey.current !== notificationKey) {
      clearSessionNotification(lastErrorNotificationKey.current)
    }
    clearSessionNotification(notificationKey)
    showSessionNotification({
      key: notificationKey,
      title: 'Kirish xatosi',
      description: error,
      type: 'error',
    })
    lastErrorNotificationKey.current = notificationKey
  }, [error])

  // Clear the edited field's error on input change
  useEffect(() => {
    if (submitAttempted.current) dismissError('email')
  }, [formData.email, dismissError])

  useEffect(() => {
    if (submitAttempted.current) dismissError('password')
  }, [formData.password, dismissError])

  // Handlers
  const handleEmailBlur = useCallback(() => {
    // Bo'sh maydonda xato chiqmaydi: u havolalarni surib, "Parolni unutdingizmi?" va "Hisob ochish"ga birinchi bosishni yo'qotardi
    if (formData.email) setEmailTouched(true)
  }, [formData.email, setEmailTouched])

  const handlePasswordKeyDown = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
    const isCapsLock = detectCapsLock(e)
    setCapsLockOn(isCapsLock)
    
    // Toggle visibility with Alt+P (less common shortcut)
    if (e.altKey && e.key === 'p') {
      e.preventDefault()
      setShowPassword(!showPassword)
    }
  }, [setCapsLockOn, setShowPassword, showPassword])

  const handlePasswordInput = useCallback((e: React.FormEvent<HTMLInputElement>) => {
    // Additional Caps Lock detection on input (for paste/autofill)
    const input = e.currentTarget
    if (input.value) {
      // Check if getModifierState is available (modern browsers)
      try {
        const nativeEvent = e.nativeEvent as InputEvent & { getModifierState?: (key: string) => boolean }
        if (nativeEvent.getModifierState) {
          const isCapsLock = nativeEvent.getModifierState('CapsLock')
          setCapsLockOn(isCapsLock)
        }
      } catch (error) {
        // Fallback - silently fail
        if (process.env.NODE_ENV === 'development') {
          console.warn('getModifierState not supported:', error)
        }
      }
    }
  }, [setCapsLockOn])

  const handleFormSubmit = useCallback((e: React.FormEvent) => {
    e.preventDefault()
    submitAttempted.current = true
    handleSubmit(e, formData)
    // Password clearing is handled inside useLoginSubmit hook
  }, [handleSubmit, formData])

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      dismissError()
      // Focus first input field for better UX
      const emailInput = document.getElementById('email')
      emailInput?.focus()
    }
  }, [dismissError])

  // Forma maydonlari faqat real blok holatlarda o‘chiriladi
  // (loading, rate-limit yoki lokal brute-force blok). CSRF yuklanayotganda
  // foydalanuvchiga email/parol kiritishga ruxsat beramiz.
  const isDisabled = checkingSession || loading || retryAfter > 0 || localBlocked

  return (
    <Card className="w-full max-w-md mx-auto" onKeyDown={handleKeyDown}>
        <CardHeader className="text-center">
        <CardTitle className="text-3xl font-bold tracking-tight">CRMFY</CardTitle>
        <CardDescription>Kompaniyangiz hisobiga kiring</CardDescription>
        {checkingSession ? (
          <p className="text-neutral-500 dark:text-neutral-400 text-xs" aria-live="polite">
            Sessiya tekshirilmoqda...
          </p>
        ) : null}
      </CardHeader>

      <form onSubmit={handleFormSubmit} name="login-form" autoComplete="on" noValidate>
        <CardContent className="space-y-6">
          <LoginAlerts
            csrfError={csrfError}
            csrfLoading={csrfLoading}
            onRetryCsrf={fetchCsrfToken}
            isOnline={isOnline}
            success={success}
            error={error}
            retryAfter={localBlocked ? remainingTime : retryAfter}
            onDismissError={() => dismissError()}
            onCopyError={copyErrorToClipboard}
          />

          <EmailField
            formData={formData}
            setFormData={setFormData}
            disabled={isDisabled}
            fieldError={fieldErrors.email}
            emailTouched={emailTouched}
            emailValidation={emailValidation}
            onBlur={handleEmailBlur}
            onSetEmailTouched={setEmailTouched}
            autoFocus={!checkingSession}
          />

          <PasswordField
            formData={formData}
            setFormData={setFormData}
            disabled={isDisabled}
            showPassword={showPassword}
            onTogglePassword={() => setShowPassword(!showPassword)}
            fieldError={fieldErrors.password}
            capsLockOn={capsLockOn}
            passwordStrength={passwordStrength}
            showPasswordStrength={showPasswordStrength}
            onKeyDown={handlePasswordKeyDown}
            onInput={handlePasswordInput}
          />

          <LoginFormFooter
            formData={formData}
            setFormData={setFormData}
            disabled={isDisabled}
            loading={loading}
          />

          <LoginSubmitButton
            loading={loading}
            success={success}
            disabled={isDisabled || !isOnline || success || csrfError || !csrfToken}
            retryAfter={localBlocked ? remainingTime : retryAfter}
          />
        </CardContent>
      </form>

      <CardFooter className="flex flex-col justify-center gap-1 border-t py-6 text-center text-sm text-neutral-500 dark:text-neutral-400">
        <p>
          Akkauntingiz yo&apos;qmi?{' '}
          <Link href="/register" className="text-primary hover:underline font-semibold">
            Hisob ochish
          </Link>
        </p>
        <p>Jamoangizga qo&apos;shilish uchun admin bilan bog&apos;laning.</p>
      </CardFooter>
    </Card>
  )
}
