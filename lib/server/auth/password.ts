import bcrypt from "bcryptjs"
import crypto from "crypto"

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10)
}

export async function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  return bcrypt.compare(password, passwordHash)
}

let dummyPasswordHashPromise: Promise<string> | null = null

/**
 * Mavjud bo'lmagan foydalanuvchilar uchun timing-attack'ga qarshi haqiqiy (60 belgili,
 * hashPassword bilan bir xil cost) bcrypt hash. bcryptjs noto'g'ri formatdagi hash uchun
 * darhol false qaytaradi, shuning uchun soxta qisqa string email enumeration'ga olib keladi.
 * Hash bir marta hisoblanadi va keshlanadi.
 */
export function getDummyPasswordHash(): Promise<string> {
  if (!dummyPasswordHashPromise) {
    dummyPasswordHashPromise = hashPassword(crypto.randomBytes(32).toString("hex")).catch((error: unknown) => {
      dummyPasswordHashPromise = null
      throw error
    })
  }
  return dummyPasswordHashPromise
}

export function hashToken(token: string): string {
  const secret = process.env.SESSION_SECRET
  if (!secret) {
    throw new Error('SESSION_SECRET environment variable must be set')
  }
  return crypto.createHash("sha256").update(token + secret).digest("hex")
}

export function generateToken(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString("hex")
}

export function createResetToken(ttlMinutes = 60) {
  const token = generateToken()
  const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000)
  return { token, tokenHash: hashToken(token), expiresAt }
}

export function sessionExpiry(days = 30): Date {
  const expiresAt = new Date()
  expiresAt.setDate(expiresAt.getDate() + days)
  return expiresAt
}

export const PASSWORD_MIN_LENGTH = 12 // Increased from 8 for better security
// bcrypt faqat birinchi 72 baytni o'qiydi: undan uzun parolning qolgan qismi himoya bermaydi
export const PASSWORD_MAX_BYTES = 72

// Common weak passwords to reject
const COMMON_PASSWORDS = new Set([
  'password', 'password123', '123456', '12345678', 'qwerty', 'abc123',
  'monkey', '1234567', 'letmein', 'trustno1', 'dragon', 'baseball',
  'iloveyou', 'master', 'sunshine', 'ashley', 'bailey', 'passw0rd',
  'shadow', '123123', '654321', 'superman', 'qazwsx', 'michael',
])

/**
 * Validates password strength with comprehensive security checks
 * Requirements:
 * - Minimum 12 characters (industry best practice)
 * - At least one uppercase letter
 * - At least one lowercase letter
 * - At least one number
 * - At least one special character
 * - Not in common password list
 */
export function validatePasswordStrength(password: string): {
  valid: boolean
  errors: string[]
} {
  const errors: string[] = []

  if (password.length < PASSWORD_MIN_LENGTH) {
    errors.push(`Parol kamida ${PASSWORD_MIN_LENGTH} ta belgidan iborat bo'lishi kerak`)
  }

  if (Buffer.byteLength(password) > PASSWORD_MAX_BYTES) {
    errors.push(`Parol juda uzun: ko'pi bilan ${PASSWORD_MAX_BYTES} ta lotin harfi, raqam yoki belgi`)
  }

  // Check for uppercase letter
  if (!/[A-Z]/.test(password)) {
    errors.push('Parol kamida bitta katta harf (A-Z) bo\'lishi kerak')
  }

  // Check for lowercase letter
  if (!/[a-z]/.test(password)) {
    errors.push('Parol kamida bitta kichik harf (a-z) bo\'lishi kerak')
  }

  // Check for number
  if (!/\d/.test(password)) {
    errors.push('Parol kamida bitta raqam (0-9) bo\'lishi kerak')
  }

  // Check for special character
  if (!/[!@#$%^&*()_+=[\]{};':"\\|,.<>/?-]/.test(password)) {
    errors.push('Parol kamida bitta maxsus belgi (!@#$%^&* va h.k.) bo\'lishi kerak')
  }

  // Check against common passwords
  if (COMMON_PASSWORDS.has(password.toLowerCase())) {
    errors.push('Bu parol juda oddiy va xavfsiz emas. Boshqa parol tanlang')
  }

  return {
    valid: errors.length === 0,
    errors,
  }
}
