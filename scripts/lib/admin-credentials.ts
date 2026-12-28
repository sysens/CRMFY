import { randomBytes } from "node:crypto"

/**
 * Bootstrap super-admin credential policy (create-admin / E2E fixture).
 *
 * - ADMIN_EMAIL va ADMIN_PASSWORD env orqali beriladi; repo ichida default yo'q.
 * - NODE_ENV=production bo'lsa zaif parol rad etiladi.
 * - Mavjud foydalanuvchining paroli faqat ADMIN_RESET_PASSWORD=true bo'lsa yangilanadi.
 * - Faqat vaqtinchalik (ephemeral) E2E DB uchun `allowEphemeralDefaults` bilan
 *   test-only email va har safar random parol ishlatiladi.
 */

export const E2E_DEFAULT_ADMIN_EMAIL = "e2e-admin@crmfy.test"
export const MIN_ADMIN_PASSWORD_LENGTH = 12
const PASSPHRASE_LENGTH = 20
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export interface AdminCredentialOptions {
  /**
   * Faqat ephemeral E2E DB uchun: env berilmagan bo'lsa test-only email va
   * random parol ishlatiladi. NODE_ENV=production da e'tiborga olinmaydi.
   */
  allowEphemeralDefaults?: boolean
}

export interface ResolvedAdminCredentials {
  email: string
  password: string
  /** Mavjud foydalanuvchi parolini qayta yozish (ADMIN_RESET_PASSWORD=true). */
  resetPassword: boolean
  /** Parol env'dan emas, random generatsiya qilingan (faqat E2E). */
  passwordGenerated: boolean
}

type EnvLike = Readonly<Record<string, string | undefined>>

export class AdminCredentialError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "AdminCredentialError"
  }
}

function countCharacterClasses(value: string): number {
  return [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((pattern) => pattern.test(value)).length
}

/**
 * Oddiy parol siyosati: kamida 12 belgi va (3 ta belgi turi yoki 20+ belgili passphrase).
 * Xato bo'lsa sababni qaytaradi, aks holda null.
 */
export function getAdminPasswordPolicyViolation(password: string, email?: string): string | null {
  if (password.length < MIN_ADMIN_PASSWORD_LENGTH) {
    return `ADMIN_PASSWORD must be at least ${MIN_ADMIN_PASSWORD_LENGTH} characters`
  }

  if (password.length < PASSPHRASE_LENGTH && countCharacterClasses(password) < 3) {
    return "ADMIN_PASSWORD must contain at least 3 of: lowercase, uppercase, digit, symbol (or be a 20+ character passphrase)"
  }

  const localPart = email?.split("@")[0]?.toLowerCase()
  if (localPart && localPart.length >= 4 && password.toLowerCase().includes(localPart)) {
    return "ADMIN_PASSWORD must not contain the admin email name"
  }

  return null
}

export function resolveAdminCredentials(
  env: EnvLike,
  options: AdminCredentialOptions = {}
): ResolvedAdminCredentials {
  const isProduction = env.NODE_ENV === "production"
  const allowEphemeralDefaults = options.allowEphemeralDefaults === true && !isProduction

  const rawEmail = env.ADMIN_EMAIL?.trim().toLowerCase() ?? ""
  const rawPassword = env.ADMIN_PASSWORD ?? ""

  let email = rawEmail
  if (!email) {
    if (!allowEphemeralDefaults) {
      throw new AdminCredentialError("ADMIN_EMAIL is required (no default admin account is shipped)")
    }
    email = E2E_DEFAULT_ADMIN_EMAIL
  }

  if (!EMAIL_PATTERN.test(email)) {
    throw new AdminCredentialError("ADMIN_EMAIL must be a valid email address")
  }

  let password = rawPassword
  let passwordGenerated = false
  if (!password) {
    if (!allowEphemeralDefaults) {
      throw new AdminCredentialError("ADMIN_PASSWORD is required (no default admin password is shipped)")
    }
    password = randomBytes(24).toString("base64url")
    passwordGenerated = true
  }

  if (isProduction) {
    const violation = getAdminPasswordPolicyViolation(password, email)
    if (violation) {
      throw new AdminCredentialError(violation)
    }
  }

  return {
    email,
    password,
    resetPassword: env.ADMIN_RESET_PASSWORD?.trim().toLowerCase() === "true",
    passwordGenerated,
  }
}
