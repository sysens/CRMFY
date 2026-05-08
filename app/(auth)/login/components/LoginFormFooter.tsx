/**
 * Login Form Footer Component
 * 
 * Login forma footer qismi (Remember me, Forgot password)
 */

'use client'

import Link from 'next/link'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { FORGOT_PASSWORD_URL } from '../constants'
import type { LoginFormData } from '../types'

interface LoginFormFooterProps {
  formData: LoginFormData
  setFormData: React.Dispatch<React.SetStateAction<LoginFormData>>
  disabled: boolean
  loading: boolean
}

export function LoginFormFooter({
  formData,
  setFormData,
  disabled,
  loading,
}: LoginFormFooterProps) {
  return (
    <div className="flex items-center justify-between px-1">
      <div className="flex items-center space-x-2">
        <Checkbox
          id="rememberMe"
          checked={formData.rememberMe}
          disabled={disabled}
          onCheckedChange={(checked) => setFormData(prev => ({ ...prev, rememberMe: !!checked }))}
          aria-label="Meni eslab qol"
        />
        <Label 
          htmlFor="rememberMe" 
          className="text-sm font-medium text-neutral-500 dark:text-neutral-400 cursor-pointer select-none mb-0"
        >
          Meni eslab qol
        </Label>
      </div>
      <Link 
        href={FORGOT_PASSWORD_URL}
        className="text-sm text-orange-500 hover:underline font-semibold transition-colors"
        tabIndex={loading ? -1 : 0}
      >
        Parolni unutdingizmi?
      </Link>
    </div>
  )
}
