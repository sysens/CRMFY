/**
 * Login Alerts Component
 * 
 * Login sahifasidagi barcha alert xabarlari
 */

'use client'

import { useRef, useEffect } from 'react'
import { Shield, WifiOff, CheckCircle2, X } from 'lucide-react'

interface LoginAlertsProps {
  csrfError: boolean
  csrfLoading: boolean
  onRetryCsrf: () => void
  isOnline: boolean
  success: boolean
  error: string | null
  retryAfter: number
  onDismissError: () => void
  onCopyError: () => Promise<void>
}

export function LoginAlerts({
  csrfError,
  csrfLoading,
  onRetryCsrf,
  isOnline,
  success,
  error,
  retryAfter,
  onDismissError,
  onCopyError,
}: LoginAlertsProps) {
  const errorRef = useRef<HTMLDivElement>(null)

  // Focus error message for screen readers
  useEffect(() => {
    if (error && errorRef.current) {
      errorRef.current.focus()
    }
  }, [error])
  return (
    <>
      {/* CSRF Error */}
      {csrfError && (
        <div 
          className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-200 px-4 py-3 rounded-xl text-sm flex items-center justify-between gap-2"
          role="alert"
          aria-live="assertive"
        >
          <div className="flex items-center gap-2">
            <Shield size={16} aria-hidden="true" />
            <span>Xavfsizlik xatosi. Sahifani yangilang.</span>
          </div>
          <button
            type="button"
            onClick={onRetryCsrf}
            disabled={csrfLoading}
            className="text-red-800 dark:text-red-200 hover:text-red-900 dark:hover:text-red-100 font-semibold underline disabled:opacity-50"
            aria-label="Qayta urinish"
          >
            {csrfLoading ? 'Yuklanmoqda...' : 'Qayta urinish'}
          </button>
        </div>
      )}

      {/* Offline warning */}
      {!isOnline && (
        <div 
          className="bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 text-yellow-800 dark:text-yellow-200 px-4 py-3 rounded-xl text-sm flex items-center gap-2"
          role="alert"
          aria-live="polite"
        >
          <WifiOff size={16} aria-hidden="true" />
          <span>Internet aloqasi yo&apos;q</span>
        </div>
      )}

      {/* Success message */}
      {success && (
        <div 
          className="bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 text-green-800 dark:text-green-200 px-4 py-3 rounded-xl text-sm flex items-center gap-2 animate-in fade-in slide-in-from-top-1"
          role="status"
          aria-live="polite"
        >
          <CheckCircle2 size={16} aria-hidden="true" />
          <span>Muvaffaqiyatli kirildi! Yo&apos;naltirilmoqda...</span>
        </div>
      )}

      {/* Error message */}
      {error && (
        <div 
          ref={errorRef}
          tabIndex={-1}
          className="bg-destructive/10 border border-destructive/20 text-destructive px-4 py-3 rounded-xl text-sm animate-in fade-in slide-in-from-top-1 flex items-start justify-between gap-2"
          role="alert"
          aria-live="assertive"
          aria-atomic="true"
        >
          <span 
            className="flex-1 max-h-20 overflow-y-auto text-sm cursor-help" 
            title={error}
            aria-label={`Xato xabari: ${error}`}
            role="status"
          >
            {error}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onCopyError}
              className="text-destructive hover:text-destructive/80 transition-colors p-1"
              aria-label="Xatoni nusxalash"
              title="Xatoni nusxalash"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect width="14" height="14" x="8" y="8" rx="2" ry="2"/>
                <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>
              </svg>
            </button>
            <button
              type="button"
              onClick={onDismissError}
              className="text-destructive hover:text-destructive/80 transition-colors p-1"
              aria-label="Xabarni yopish"
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Retry timer */}
      {retryAfter > 0 && (
        <div 
          className="bg-orange-50 dark:bg-orange-900/20 border border-orange-200 dark:border-orange-800 text-orange-800 dark:text-orange-200 px-4 py-3 rounded-xl text-sm text-center"
          role="status"
          aria-live="polite"
        >
          Qaytadan urinish uchun <strong>{retryAfter}</strong> soniya kuting
        </div>
      )}
    </>
  )
}
