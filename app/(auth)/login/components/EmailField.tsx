/**
 * Email Field Component
 *
 * Email input maydoni
 */

'use client'

import { useRef, useEffect, useCallback } from 'react'
import { Mail } from 'lucide-react'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { AUTOFILL_DETECTION_DELAY_MS } from '../constants'
import type { LoginFormData, EmailValidation } from '../types'

interface EmailFieldProps {
  formData: LoginFormData
  setFormData: React.Dispatch<React.SetStateAction<LoginFormData>>
  disabled: boolean
  fieldError?: string
  emailTouched: boolean
  emailValidation: EmailValidation
  onBlur: () => void
  onSetEmailTouched: (touched: boolean) => void
  autoFocus?: boolean
}

export function EmailField({
  formData,
  setFormData,
  disabled,
  fieldError,
  emailTouched,
  emailValidation,
  onBlur,
  onSetEmailTouched,
  autoFocus = false,
}: EmailFieldProps) {
  const emailInputRef = useRef<HTMLInputElement>(null)

  // Focus management
  useEffect(() => {
    if (autoFocus && emailInputRef.current) {
      emailInputRef.current.focus()
    }
  }, [autoFocus])

  // Detect autofill (cross-browser support)
  useEffect(() => {
    const detectAutofill = () => {
      // Check if component is still mounted and ref exists
      if (!emailInputRef.current) return

      // Check webkit autofill (Chrome, Safari)
      const isWebkitAutofill = emailInputRef.current.matches(':-webkit-autofill')
      // Check if input has value (fallback for Firefox and other browsers)
      const hasValue = emailInputRef.current.value.length > 0

      if (isWebkitAutofill || hasValue) {
        onSetEmailTouched(true)
      }
    }

    const timer = setTimeout(detectAutofill, AUTOFILL_DETECTION_DELAY_MS)
    return () => clearTimeout(timer)
  }, [onSetEmailTouched])

  const hasError = !!fieldError || (emailTouched && !emailValidation.valid)
  const errorMessage = fieldError || (emailTouched ? emailValidation.message : undefined)

  const handleEmailChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData((prev) => ({ ...prev, email: e.target.value }))
    // Tuzatayotganda eski xato turmasin, maydondan chiqqanda qayta tekshiriladi
    onSetEmailTouched(false)
  }, [setFormData, onSetEmailTouched])

  return (
    <div className="space-y-2">
      <Label htmlFor="email" className="font-semibold ml-1">Email</Label>
      <div className="relative group">
        <Mail
          className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-500 dark:text-neutral-400 group-focus-within:text-primary transition-colors"
          size={18}
          aria-hidden="true"
        />
        <Input
          ref={emailInputRef}
          id="email"
          name="email"
          type="email"
          required
          disabled={disabled}
          value={formData.email}
          onChange={handleEmailChange}
          onBlur={onBlur}
          placeholder="misol@mail.com"
          className={cn(
            "pl-11 transition-all",
            hasError && "border-destructive ring-destructive/10"
          )}
          aria-label="Email manzili"
          aria-describedby={errorMessage ? "email-error" : undefined}
          aria-invalid={hasError}
          autoComplete="username email"
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
        />
      </div>
      {errorMessage && (
        <p
          id="email-error"
          className="text-xs font-medium text-destructive ml-1"
          role="alert"
        >
          {errorMessage}
        </p>
      )}
    </div>
  )
}
