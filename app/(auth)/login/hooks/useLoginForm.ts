/**
 * Login Form Hook
 * 
 * Login forma boshqaruvi uchun custom hook
 */

import { useState, useEffect, useSyncExternalStore } from 'react'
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

const subscribeNoop = () => () => {}

export function useLoginForm(): UseLoginFormReturn {
  const [formData, setFormData] = useState<LoginFormData>({
    email: '',
    password: '',
    rememberMe: false,
  })
  const [hasLoadedStoredLogin, setHasLoadedStoredLogin] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [capsLockOn, setCapsLockOn] = useState(false)

  // Serverda localStorage yo'q: saqlangan qiymatlar gidratsiyadan keyin o'qiladi
  const hydrated = useSyncExternalStore(subscribeNoop, () => true, () => false)
  if (hydrated && !hasLoadedStoredLogin) {
    setHasLoadedStoredLogin(true)
    try {
      const savedEmail = localStorage.getItem(STORAGE_KEY_LOGIN_EMAIL) || ''
      const rememberMe = localStorage.getItem(STORAGE_KEY_REMEMBER_ME) === 'true'

      setFormData((current) => ({
        ...current,
        email: savedEmail,
        rememberMe,
      }))
    } catch {
      // Brauzer xotirasi bloklangan bo'lsa ham forma ishlashi kerak.
    }
  }

  // Save email preference after browser storage has been loaded.
  useEffect(() => {
    if (!hasLoadedStoredLogin) {
      return
    }

    try {
      if (formData.rememberMe && formData.email) {
        localStorage.setItem(STORAGE_KEY_LOGIN_EMAIL, formData.email)
        localStorage.setItem(STORAGE_KEY_REMEMBER_ME, 'true')
      } else if (!formData.rememberMe) {
        // Umumiy kompyuterda email keyingi odamga ko'rinib qolmasin
        localStorage.removeItem(STORAGE_KEY_LOGIN_EMAIL)
        localStorage.setItem(STORAGE_KEY_REMEMBER_ME, 'false')
      }
    } catch {
      // Some browsers block storage in strict privacy modes; login must still work.
    }
  }, [hasLoadedStoredLogin, formData.rememberMe, formData.email])

  return {
    formData,
    setFormData,
    showPassword,
    setShowPassword,
    capsLockOn,
    setCapsLockOn,
  }
}
