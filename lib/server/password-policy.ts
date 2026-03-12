import { validatePasswordStrength } from "@/lib/server/auth/password"

export function validatePassword(password: string): { valid: boolean; error?: string } {
  const result = validatePasswordStrength(password)
  if (result.valid) {
    return { valid: true }
  }

  return { valid: false, error: result.errors[0] ?? "Parol xavfsizlik talablariga javob bermaydi" }
}
