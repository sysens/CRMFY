/**
 * Email Validation Hook
 * 
 * Email validatsiyasi uchun custom hook
 */

import { useState, useEffect } from 'react'
import { validateEmailFormat } from '@/lib/client/validation'
import type { EmailValidation } from '../types'

interface UseEmailValidationProps {
  email: string
}

interface UseEmailValidationReturn {
  emailTouched: boolean
  setEmailTouched: (touched: boolean) => void
  emailValidation: EmailValidation
}

export function useEmailValidation({ email }: UseEmailValidationProps): UseEmailValidationReturn {
  const [emailTouched, setEmailTouched] = useState(false)
  const [emailValidation, setEmailValidation] = useState<EmailValidation>({ valid: true })

  useEffect(() => {
    // Run validation if email is not empty (even if not touched for autofill)
    if (email) {
      const validation = validateEmailFormat(email)
      setEmailValidation(validation)
    } else if (emailTouched) {
      // Only show "required" error if user has touched the field
      setEmailValidation({ valid: false, message: "Email kiritilishi shart" })
    } else {
      // Reset validation if email is empty and not touched
      setEmailValidation({ valid: true })
    }
  }, [email, emailTouched])

  return {
    emailTouched,
    setEmailTouched,
    emailValidation,
  }
}
