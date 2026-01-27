/**
 * Login Form Hook
 * 
 * Login forma boshqaruvi uchun custom hook
 */

import { useState, useEffect } from 'react'
import type { LoginFormData } from '../types'
import { 
  STORAGE_KEY_LOGIN_EMAIL, 
  STORAGE_KEY_REMEMBER_ME 
} from '../constants'

interface UseLoginFormReturn {
  formData: LoginFormData
  setFormData: React.Dispatch<React.SetStateAction<LoginFormData>>
  showPassword: boolean
  setShowPassword: (show: boolean) => void
  capsLockOn: boolean
  setCapsLockOn: (on: boolean) => void
}

export function useLoginForm(): UseLoginFormReturn {
  const [formData, setFormData] = useState<LoginFormData>(() => {
    if (typeof window !== 'undefined') {
      const savedEmail = sessionStorage.getItem(STORAGE_KEY_LOGIN_EMAIL) || ''
      const rememberMe = localStorage.getItem(STORAGE_KEY_REMEMBER_ME) === 'true'
      return { 
        email: savedEmail, 
        password: '', 
        rememberMe 
      }
    }
    return { email: '', password: '', rememberMe: false }
  })
  
  const [showPassword, setShowPassword] = useState(false)
  const [capsLockOn, setCapsLockOn] = useState(false)

  // Save email preference
  useEffect(() => {
    if (typeof window !== 'undefined') {
      if (formData.rememberMe && formData.email) {
        sessionStorage.setItem(STORAGE_KEY_LOGIN_EMAIL, formData.email)
        localStorage.setItem(STORAGE_KEY_REMEMBER_ME, 'true')
      } else if (!formData.rememberMe) {
        // Only update rememberMe preference, don't clear email until logout
        localStorage.setItem(STORAGE_KEY_REMEMBER_ME, 'false')
      }
    }
  }, [formData.rememberMe, formData.email])

  return {
    formData,
    setFormData,
    showPassword,
    setShowPassword,
    capsLockOn,
    setCapsLockOn,
  }
}
