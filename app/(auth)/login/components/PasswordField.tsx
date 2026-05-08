/**
 * Password Field Component
 *
 * Parol input maydoni
 */

'use client'

import { useCallback } from 'react'
import { Lock, Eye, EyeOff, AlertTriangle } from 'lucide-react'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { cn } from '@/lib/utils'
import { getStrengthLabel } from '@/lib/client/password-strength'
import type { LoginFormData, PasswordStrengthResult } from '../types'

interface PasswordFieldProps {
  formData: LoginFormData
  setFormData: React.Dispatch<React.SetStateAction<LoginFormData>>
  disabled: boolean
  showPassword: boolean
  onTogglePassword: () => void
  fieldError?: string
  capsLockOn: boolean
  passwordStrength: PasswordStrengthResult
  showPasswordStrength: boolean
  onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void
  onInput?: (e: React.FormEvent<HTMLInputElement>) => void
}

export function PasswordField({
  formData,
  setFormData,
  disabled,
  showPassword,
  onTogglePassword,
  fieldError,
  capsLockOn,
  passwordStrength,
  showPasswordStrength,
  onKeyDown,
  onInput,
}: PasswordFieldProps) {
  const handlePasswordChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData((prev) => ({ ...prev, password: e.target.value }))
  }, [setFormData])

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between ml-1">
        <Label htmlFor="password" className="font-semibold">Parol</Label>
      </div>
      <div className="relative group">
        <Lock
          className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-500 dark:text-neutral-400 group-focus-within:text-orange-500 transition-colors"
          size={18}
          aria-hidden="true"
        />
        <Input
          id="password"
          name="password"
          type={showPassword ? "text" : "password"}
          required
          disabled={disabled}
          value={formData.password}
          onChange={handlePasswordChange}
          onKeyDown={onKeyDown}
          onInput={onInput}
          placeholder="••••••••"
          className={cn(
            "pl-11 pr-11 transition-all",
            fieldError && "border-destructive ring-destructive/10"
          )}
          aria-label="Parol"
          aria-describedby={fieldError ? "password-error" : undefined}
          aria-invalid={!!fieldError}
          autoComplete="current-password"
        />
        <button
          type="button"
          onClick={onTogglePassword}
          disabled={disabled}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-neutral-50 transition-colors p-1 disabled:opacity-50"
          aria-label={showPassword ? "Parolni yashirish" : "Parolni ko'rsatish"}
          aria-pressed={showPassword}
          title="Alt+P bilan ham toggle qilish mumkin"
        >
          {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>

      {/* Caps Lock warning */}
      {capsLockOn && (
        <div className="flex items-center gap-2 text-xs text-yellow-600 dark:text-yellow-400 ml-1">
          <AlertTriangle size={14} aria-hidden="true" />
          <span>Caps Lock yoqilgan</span>
        </div>
      )}

      {/* Password strength indicator */}
      {showPasswordStrength && (
        <div className="space-y-1 ml-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-neutral-500 dark:text-neutral-400">Parol kuchi:</span>
            <span className={cn("font-medium", passwordStrength.color)}>
              {getStrengthLabel(passwordStrength.strength)}
            </span>
          </div>
          <Progress value={passwordStrength.score} className="h-1" />
          {passwordStrength.feedback.length > 0 && passwordStrength.score < 80 && (
            <ul className="text-xs text-neutral-500 dark:text-neutral-400 space-y-0.5 mt-1">
              {passwordStrength.feedback.slice(0, 3).map((feedback, i) => (
                <li key={`feedback-${i}-${feedback.slice(0, 10)}`} className="truncate">
                  • {feedback}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {fieldError && (
        <p
          id="password-error"
          className="text-xs font-medium text-destructive ml-1"
          role="alert"
        >
          {fieldError}
        </p>
      )}
    </div>
  )
}
