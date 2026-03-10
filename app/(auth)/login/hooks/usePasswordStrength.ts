/**
 * Password Strength Hook
 * 
 * Parol kuchini tekshirish uchun custom hook
 */

import { useMemo } from 'react'
import { useDebounce } from '@/lib/client/hooks'
import { checkPasswordStrength } from '@/lib/client/password-strength'
import { PASSWORD_DEBOUNCE_DELAY_MS } from '../constants'
import type { PasswordStrengthResult } from '../types'

interface UsePasswordStrengthProps {
  password: string
}

interface UsePasswordStrengthReturn {
  passwordStrength: PasswordStrengthResult
  showPasswordStrength: boolean
}

export function usePasswordStrength({ password }: UsePasswordStrengthProps): UsePasswordStrengthReturn {
  const debouncedPassword = useDebounce(password, PASSWORD_DEBOUNCE_DELAY_MS)
  const passwordStrength = useMemo<PasswordStrengthResult>(
    () => checkPasswordStrength(debouncedPassword),
    [debouncedPassword]
  )

  return {
    passwordStrength,
    showPasswordStrength: false,
  }
}
