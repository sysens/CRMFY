/**
 * Email Validation Hook
 * 
 * Email validatsiyasi uchun custom hook
 */

import { useMemo, useState } from 'react'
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
  const emailValidation = useMemo<EmailValidation>(() => {
    if (email) {
      return validateEmailFormat(email)
    }

    if (emailTouched) {
      return { valid: false, message: "Email kiritilishi shart" }
    }

    return { valid: true }
  }, [email, emailTouched])

  return {
    emailTouched,
    setEmailTouched,
    emailValidation,
  }
}
