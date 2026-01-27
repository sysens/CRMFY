/**
 * Login Submit Button Component
 * 
 * Login forma submit tugmasi
 */

'use client'

import { Loader2, CheckCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { usePrefersReducedMotion } from '@/lib/client/hooks'

interface LoginSubmitButtonProps {
  loading: boolean
  success: boolean
  disabled: boolean
  retryAfter: number
}

export function LoginSubmitButton({
  loading,
  success,
  disabled,
  retryAfter,
}: LoginSubmitButtonProps) {
  // Safe hook call with fallback
  let prefersReducedMotion = false
  try {
    prefersReducedMotion = usePrefersReducedMotion()
  } catch (error) {
    // Fallback to false if hook fails
    if (process.env.NODE_ENV === 'development') {
      console.warn('usePrefersReducedMotion hook failed:', error)
    }
    prefersReducedMotion = false
  }

  return (
    <Button
      type="submit"
      disabled={disabled}
      className="w-full h-11 font-bold rounded-xl shadow-lg shadow-primary/20 transition-all active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed"
      aria-label="Tizimga kirish"
    >
      {loading ? (
        <>
          <Loader2 
            className={cn(
              "mr-2 h-4 w-4",
              !prefersReducedMotion && "animate-spin"
            )} 
            aria-hidden="true" 
          />
          <span>Kirilmoqda...</span>
        </>
      ) : success ? (
        <>
          <CheckCircle2 className="mr-2 h-4 w-4" aria-hidden="true" />
          <span>Muvaffaqiyatli!</span>
        </>
      ) : retryAfter > 0 ? (
        <span>{retryAfter}s</span>
      ) : (
        'Kirish'
      )}
    </Button>
  )
}
