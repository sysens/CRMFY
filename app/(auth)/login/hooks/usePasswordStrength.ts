/**
 * Password Strength Hook
 * 
 * Parol kuchini tekshirish uchun custom hook
 */

import { useState, useEffect } from 'react'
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
  const [passwordStrength, setPasswordStrength] = useState<PasswordStrengthResult>(checkPasswordStrength(''))
  const [showPasswordStrength, setShowPasswordStrength] = useState(false)

  useEffect(() => {
    if (debouncedPassword) {
      const strength = checkPasswordStrength(debouncedPassword)
      setPasswordStrength(strength)
      setShowPasswordStrength(true)
    } else {
      setShowPasswordStrength(false)
    }
  }, [debouncedPassword])

  return {
    passwordStrength,
    showPasswordStrength,
  }
}
